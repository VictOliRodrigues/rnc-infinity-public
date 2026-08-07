'use server';

/**
 * Server action da correção pós-assinatura (escopo §3 e §6) — E8 · T8.3.
 *
 * §3 fixa a regra transversal: *"campo assinado não é mais editável. Correção
 * depois da assinatura só pelo RGQ, com justificativa obrigatória e registro no
 * log de auditoria."* §6 põe a linha na matriz: *"Editar após assinatura | RGQ
 * (com justificativa, gera log) | qualquer"*.
 *
 * Espinha, nesta ordem: `exigirSessao()` → `criarCorrecaoSchema` → `obterRnc`
 * (visibilidade no `where`) → `podeExecutar(CORRIGIR, ctx)` → filtro por
 * `camposCorrigiveis` → `alteracoes()` → `corrigirRnc` (com a auditoria, na
 * mesma transação) → `revalidatePath`.
 *
 * Cinco decisões que valem registrar, porque cada uma parece um descuido quando
 * lida isolada:
 *
 * 1. **Não há guarda de ESTADO, e isso é deliberado.** É a única action do
 *    sistema sem uma: §6 diz "qualquer", encerrados inclusive. É justamente na
 *    RNC encerrada que a correção importa — não sobra nenhum outro caminho de
 *    escrita, e um erro de digitação seria eterno. Não "conserte" a ausência.
 * 2. **Papel errado LANÇA `ErroAutorizacao`** (contrato de E6). Sem guarda de
 *    estado antes dela, esta é a primeira e única guarda de permissão.
 * 3. **Não pede senha.** §4 lista três assinaturas — abertura, tratativa e
 *    verificação —, e corrigir não é nenhuma delas. É ato administrativo do RGQ,
 *    como o cancelamento (E7): o que o protege é a **justificativa obrigatória**
 *    (§6) mais a confirmação explícita da tela. Uma senha aqui consumiria
 *    tentativa do rate limit de assinatura sem ser assinatura.
 * 4. **`garantirNaoAssinado` NÃO participa deste caminho.** Ele continua sendo a
 *    porta do fluxo normal (abertura, tratativa, verificação); a correção é o
 *    "outro caminho" que a própria docstring dele anuncia, e passa por
 *    `AcaoRnc.CORRIGIR` + justificativa + `RNC_CORRIGIDA` no log.
 * 5. **Correção sem alteração nenhuma é recusada.** Um log com `alteracoes: []`
 *    seria uma linha dizendo que algo aconteceu sem dizer o quê — numa tabela
 *    append-only, que não pode ser limpa depois.
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  AcaoRnc,
  ErroAutorizacao,
  alteracoes,
  camposCorrigiveis,
  criarCorrecaoSchema,
  dataIsoParaData,
  podeExecutar,
  type CampoCorrigivel,
  type Disposicao,
  type TipoNaoConformidade,
} from '@rnc/core';
import { corrigirRnc as corrigirRncDb, type CamposCorrecao } from '@rnc/db';

import { carimboAuditoria } from '@/lib/auditoria';
import { obterRnc, type RncDetalhe } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { exigirSessao } from '@/lib/sessao';

export type ResultadoCorrecao = { ok: true } | { ok: false; mensagem: string };

/** Rota da lista de RNC (E5 · T5.2) — revalidada quando o documento muda. */
const ROTA_LISTA_RNC = '/rnc';

/** Mensagens de falha esperada (não excepcional). */
const MSG_NAO_ENCONTRADA =
  'RNC não encontrada ou fora do seu alcance de visibilidade.';
const MSG_CAMPO_NAO_CORRIGIVEL =
  'Um dos campos enviados não pode ser corrigido nesta RNC. Recarregue e tente novamente.';
const MSG_SEM_ALTERACAO =
  'Nenhum campo foi alterado. Ajuste algum valor antes de registrar a correção.';
const MSG_ESTADO_MUDOU =
  'A situação desta RNC mudou enquanto você preenchia. Recarregue e tente novamente.';

/**
 * A entrada da correção.
 *
 * Todo campo de conteúdo é **opcional**: a correção conserta o que estiver
 * errado, um campo ou onze. `status`, `solucaoAdequada` e os carimbos de
 * assinatura **não estão aqui** — e o `strip` do `z.object` é o que impede a
 * versão forjada de chegar ao `data` do Prisma por chamada direta.
 */
export type EntradaCorrigirRnc = {
  rncId: string;
  justificativa: string;

  // Seção 1 — Emitente (§5.4)
  dataOcorrido?: string;
  tipos?: TipoNaoConformidade[];
  terceiroEnvolvido?: string;
  descricao?: string;

  // Seção 2 — Tratativa (§5.6)
  disposicoes?: Disposicao[];
  disposicaoOutro?: string;
  descricaoDisposicao?: string;
  dataResolucao?: string;

  // Seção 3 — Eficácia (§5.7)
  dataReinspecao?: string;
  numeroRacLegado?: string;
  observacoes?: string;
};

/**
 * O valor atual de um campo corrigível, como o documento o guarda.
 *
 * Existe para que o "antes" do log saia do **documento**, e não do que o cliente
 * disser que era: `alteracoes()` compara os dois lados, e um "antes" vindo de
 * fora deixaria a trilha nascer mentindo.
 */
function valorAtual(rnc: RncDetalhe, campo: CampoCorrigivel): unknown {
  switch (campo) {
    case 'dataOcorrido':
      return rnc.dataOcorrido;
    case 'tipos':
      return rnc.tipos;
    case 'terceiroEnvolvido':
      return rnc.terceiroEnvolvido;
    case 'descricao':
      return rnc.descricao;
    case 'disposicoes':
      return rnc.disposicoes;
    case 'disposicaoOutro':
      return rnc.disposicaoOutro;
    case 'descricaoDisposicao':
      return rnc.descricaoDisposicao;
    case 'dataResolucao':
      return rnc.dataResolucao;
    case 'dataReinspecao':
      return rnc.dataReinspecao;
    case 'observacoes':
      return rnc.observacoes;
  }
}

/** Os campos de data, que trafegam como string ISO e viram `Date` na coluna. */
const CAMPOS_DE_DATA: ReadonlySet<CampoCorrigivel> = new Set([
  'dataOcorrido',
  'dataResolucao',
  'dataReinspecao',
]);

/**
 * Corrige campos de um documento já assinado.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o RGQ (§6 — corrigir é só dele). A tela nem renderiza para os outros
 *   perfis, mas server action é endpoint HTTP.
 */
export async function corrigirRnc(
  entrada: EntradaCorrigirRnc,
): Promise<ResultadoCorrecao> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar ANTES de tocar o banco. O "hoje" de referência é o do SERVIDOR: o
  //    `max` do campo de data na tela não impede envio programático. O `strip`
  //    do schema descarta `status`, `solucaoAdequada` e carimbos forjados.
  const schema = criarCorrecaoSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { rncId, justificativa, ...enviados } = analise.data;

  // 3. Carregar com a visibilidade no `where`. `null` = não existe OU invisível.
  const rnc = await obterRnc(sessao, rncId);
  if (!rnc) return { ok: false, mensagem: MSG_NAO_ENCONTRADA };

  // 4. Guarda de PAPEL. Não há guarda de estado antes — §6 autoriza em qualquer
  //    estado (nota 1 do módulo). Papel errado LANÇA.
  const podeCorrigir = podeExecutar(AcaoRnc.CORRIGIR, {
    papel: sessao.papel,
    status: rnc.status,
    // Ser o responsável não dá a ação (`CORRIGIR` é `soRgq`), mas o contexto é o
    // mesmo da matriz — montá-lo por inteiro é o que impede a divergência.
    ehResponsavel: rnc.responsavelId !== null && rnc.responsavelId === sessao.id,
  });
  if (!podeCorrigir) {
    throw new ErroAutorizacao('Somente a Gestão da Qualidade pode corrigir uma RNC.');
  }

  // 5. Filtrar pelo que ESTA RNC aceita corrigir. O critério é a assinatura, não
  //    o status: não há o que corrigir onde ninguém assinou — isso é o fluxo
  //    normal, e desviá-lo por aqui gravaria a seção sem carimbo.
  const permitidos = new Set<string>(camposCorrigiveis(rnc));
  const chavesEnviadas = Object.entries(enviados)
    .filter(([, valor]) => valor !== undefined)
    .map(([chave]) => chave);

  if (chavesEnviadas.some((chave) => !permitidos.has(chave))) {
    return { ok: false, mensagem: MSG_CAMPO_NAO_CORRIGIVEL };
  }

  // 6. Comparar com o DOCUMENTO. O "antes" sai do banco, nunca do cliente.
  const antes: Record<string, unknown> = {};
  const depois: Record<string, unknown> = {};
  const campos: Record<string, unknown> = {};

  for (const chave of chavesEnviadas) {
    const campo = chave as CampoCorrigivel;
    const enviado = (enviados as Record<string, unknown>)[chave];

    // Data civil vira `Date` ancorada ao meio-dia UTC pelo core: uma string ISO
    // crua no `data` do Prisma seria meia-noite **UTC**, ou seja, o dia anterior
    // em São Paulo.
    const valor = CAMPOS_DE_DATA.has(campo)
      ? dataIsoParaData(enviado as string)
      : enviado;

    antes[campo] = valorAtual(rnc, campo);
    depois[campo] = valor;
    campos[campo] = valor;
  }

  const mudancas = alteracoes(antes, depois);
  if (mudancas.length === 0) {
    return { ok: false, mensagem: MSG_SEM_ALTERACAO };
  }

  // 7. Gravar. `statusEsperado` sai do `rnc.status` já lido — guarda otimista,
  //    não transição: `status` NÃO é escrito (§3, sem reabertura). O log entra na
  //    mesma transação, com a justificativa de §6 e o antes/depois completo — o
  //    documento guarda só o valor novo, e o anterior só sobrevive na trilha.
  const confirmado = await corrigirRncDb({
    rncId,
    campos: campos as CamposCorrecao,
    statusEsperado: rnc.status,
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RNC_CORRIGIDA, {
      corrigidoPor: sessao.nome,
      corrigidoPorUsername: sessao.username,
      justificativa,
      alteracoes: mudancas,
    }),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 8. Revalidar as duas telas: a lista pode mostrar campo corrigido (tipo,
  //    data), e o detalhe precisa da marca de "corrigido" e do item novo no
  //    histórico — os dois derivam do log que acabou de ser gravado.
  revalidatePath(ROTA_LISTA_RNC);
  revalidatePath(`/rnc/${rncId}`);
  return { ok: true };
}
