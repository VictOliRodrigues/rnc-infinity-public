'use server';

/**
 * Server actions do encerramento (escopo §5.7 e §6) — E7 · T7.1, T7.2 e T7.3.
 *
 * As **duas saídas** do ciclo (§3: todo caminho termina em estado fechado, sem
 * reabertura):
 *
 * - `registrarVerificacao` — a reinspeção do RGQ, que encerra a RNC como
 *   `ENCERRADA_EFICAZ` ou `ENCERRADA_INEFICAZ` (§5.7). É a **terceira e última**
 *   das três assinaturas de §4.
 * - `cancelarRnc` — o cancelamento com justificativa (§6).
 *
 * **Por que moram no mesmo arquivo.** Compartilham a leitura de autorização
 * (`obterRnc`), as mensagens de estado e a conversão de `ErroTransicao` em
 * `ErroAutorizacao`. Um `verificacao.ts` com uma função `cancelarRnc` dentro
 * mentiria no nome; dois arquivos duplicariam a espinha por causa de uma função.
 *
 * Espinha obrigatória (reference doc `rnc-web.md`), nesta ordem:
 * `exigirSessao()` → Zod compartilhado → `obterRnc` (visibilidade no `where`) →
 * guarda de **estado** → `transicao()` (guarda de papel/pessoa **e** destino) →
 * [verificação] `confirmarAssinatura` → escrita em `@rnc/db` → `revalidatePath`.
 *
 * Quatro decisões que valem registrar:
 *
 * 1. **A autorização passa por `transicao()` (T7.4), não por `podeExecutar`
 *    direto.** É `transicao` que devolve o `statusDestino`, e é ela que lança
 *    quando a combinação de ação, papel, estado e pessoa é inválida. Com isso o
 *    literal de status **sai** de `apps/web`: nem a action nem o `@rnc/db`
 *    nomeiam o estado resultante.
 * 2. **Estado errado devolve `{ ok: false }`; papel/pessoa errados LANÇAM
 *    `ErroAutorizacao`.** Contrato herdado de E6. Por isso a guarda de estado vem
 *    **antes** de `transicao()`: chamá-la primeiro faria "a RNC já está
 *    encerrada" chegar à tela como erro de permissão.
 * 3. **`registrarVerificacao` valida ANTES de assinar.** Argon2id é caro e
 *    consome tentativa do rate limit (5/15min); formulário inválido não pode
 *    gastar uma. `assinadoRgqEm` recebe **o mesmo instante** do carimbo, nunca
 *    uma segunda leitura do relógio.
 * 4. **`cancelarRnc` não assina** (decisão 5 do plano). §4 lista três
 *    assinaturas — abertura, tratativa e verificação. O cancelamento é ato
 *    administrativo do RGQ, como a designação (§5.5, "modal simples"): o que o
 *    protege é a **justificativa obrigatória** (§6) mais a confirmação explícita
 *    de irreversibilidade, que é etapa de UI.
 *
 * **Log de auditoria (E8 · T8.1):** §9 lista "cada assinatura" e "cancelamento".
 * O `detalhe` da verificação carrega o **desfecho** (e o nº da RAC, quando há),
 * porque é ele que liga a RNC ao ciclo de ação corretiva de fora do sistema
 * (§12) e não há reabertura para reconstituí-lo (§3). O do cancelamento carrega
 * o **estado de origem**, que o documento não guarda: depois do ato, `status` é
 * `CANCELADA` e ponto. A justificativa continua também na coluna própria — o log
 * é a trilha, não a explicação do estado.
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  AcaoTransicao,
  ErroAutorizacao,
  ErroTransicao,
  StatusRnc,
  cancelamentoSchema,
  criarVerificacaoSchema,
  dataIsoParaData,
  ehStatusEmAberto,
  transicao,
  type ContextoAcao,
} from '@rnc/core';
import {
  cancelarRnc as cancelarRncDb,
  registrarVerificacao as registrarVerificacaoDb,
} from '@rnc/db';

import { ErroAssinaturaRecusada, confirmarAssinatura } from '@/lib/assinatura';
import { carimboAuditoria } from '@/lib/auditoria';
import { obterRnc } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { ErroBloqueio } from '@/lib/rate-limit';
import { exigirSessao, type SessaoAtual } from '@/lib/sessao';

/** Retorno comum das duas actions — sucesso, ou falha com mensagem para a tela. */
export type ResultadoEncerramento = { ok: true } | { ok: false; mensagem: string };

/** Rota da lista de RNC (E5 · T5.2) — revalidada quando o estado muda. */
const ROTA_LISTA_RNC = '/rnc';

/** Mensagens de falha esperada (não excepcional). */
const MSG_NAO_ENCONTRADA =
  'RNC não encontrada ou fora do seu alcance de visibilidade.';
const MSG_ESTADO_VERIFICACAO =
  'Esta RNC não está aguardando verificação de eficácia.';
const MSG_ESTADO_CANCELAMENTO =
  'Esta RNC já está encerrada e não pode ser cancelada.';
const MSG_ESTADO_MUDOU =
  'A situação desta RNC mudou enquanto você preenchia. Recarregue e tente novamente.';

export type EntradaRegistrarVerificacao = {
  rncId: string;
  /** Dia inteiro em ISO `AAAA-MM-DD` — ver `@rnc/core/datas`. */
  dataReinspecao: string;
  solucaoAdequada: boolean;
  observacoes?: string;
  /** Reconfirmação de senha do modal de assinatura (§4). */
  senha: string;
};

export type EntradaCancelarRnc = {
  rncId: string;
  justificativa: string;
};

/** A RNC como as actions a leem para autorizar — o recorte de `obterRnc`. */
type RncAutorizacao = { status: StatusRnc; responsavelId: string | null };

/** O contexto que a matriz §6 observa, montado a partir da RNC e da sessão. */
function contextoDe(rnc: RncAutorizacao, sessao: SessaoAtual): ContextoAcao {
  return {
    papel: sessao.papel,
    status: rnc.status,
    // Ser o responsável é sobre a PESSOA designada, não sobre o papel.
    ehResponsavel: rnc.responsavelId !== null && rnc.responsavelId === sessao.id,
  };
}

/**
 * O destino da transição, convertendo a recusa do domínio no erro da web.
 *
 * `transicao` lança `ErroTransicao` (vocabulário do core); a fronteira da web
 * fala `ErroAutorizacao`, que é o que E3–E6 já lançam e o que o `ModalAssinatura`
 * e as telas sabem tratar. Traduzir aqui mantém o contrato de E6 intacto sem
 * obrigar o core a conhecer a camada de cima.
 */
function destinoAutorizado(
  acao: AcaoTransicao,
  ctx: ContextoAcao,
  mensagem: string,
): StatusRnc {
  try {
    return transicao(acao, ctx);
  } catch (erro) {
    if (erro instanceof ErroTransicao) throw new ErroAutorizacao(mensagem);
    throw erro;
  }
}

/**
 * Registra a verificação da eficácia e encerra a RNC (§5.7).
 *
 * "Sim" → `ENCERRADA_EFICAZ`; "Não" → `ENCERRADA_INEFICAZ` com o nº da RAC
 * gravado. Qual dos dois é decisão de `transicao()`, a partir da ação escolhida
 * aqui — o cliente não alcança o estado resultante.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o RGQ (§5.7 — a seção 3 é exclusiva dele).
 */
export async function registrarVerificacao(
  entrada: EntradaRegistrarVerificacao,
): Promise<ResultadoEncerramento> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar ANTES de assinar. O "hoje" de referência é o do SERVIDOR — o
  //    `max` do campo de data na tela não impede envio programático.
  const schema = criarVerificacaoSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { dataReinspecao, solucaoAdequada, observacoes } = analise.data;

  // 3. Carregar com a visibilidade no `where`. `null` = não existe OU invisível.
  const rnc = await obterRnc(sessao, entrada.rncId);
  if (!rnc) return { ok: false, mensagem: MSG_NAO_ENCONTRADA };

  // 4a. Guarda de ESTADO, antes da de papel: "já encerrada" é resposta de
  //     formulário, não falha de permissão. Estado terminal cai aqui (§3).
  if (rnc.status !== StatusRnc.AGUARDANDO_VERIFICACAO) {
    return { ok: false, mensagem: MSG_ESTADO_VERIFICACAO };
  }

  // 4b. Guarda de PAPEL **e** destino, numa consulta só (T7.4). A resposta de
  //     "solução adequada" é o que desdobra a ação de UI `VERIFICAR` em duas.
  const acao = solucaoAdequada
    ? AcaoTransicao.VERIFICAR_EFICAZ
    : AcaoTransicao.VERIFICAR_INEFICAZ;
  const statusDestino = destinoAutorizado(
    acao,
    contextoDe(rnc, sessao),
    'Somente a Gestão da Qualidade pode verificar a eficácia desta RNC.',
  );

  // 5. Assinar (§4). Só agora a senha é verificada. Recusa e bloqueio voltam
  //    como mensagem — quem lança para o modal é o formulário.
  let carimbo;
  try {
    carimbo = await confirmarAssinatura(entrada.senha);
  } catch (erro) {
    if (erro instanceof ErroAssinaturaRecusada || erro instanceof ErroBloqueio) {
      return { ok: false, mensagem: erro.message };
    }
    throw erro;
  }

  // 6. Gravar a seção 3, campo a campo (nunca `...entrada`: é o que impede a
  //    senha em claro e um `status`/`rgqId` forjados de chegarem à camada de
  //    dados). `rgqId` vem da SESSÃO (§5.7 — o usuário logado, somente leitura).
  //    `assinadoRgqEm` recebe o MESMO instante do carimbo. Guarda otimista.
  const confirmado = await registrarVerificacaoDb({
    rncId: entrada.rncId,
    rgqId: sessao.id,
    dataReinspecao: dataIsoParaData(dataReinspecao),
    solucaoAdequada,
    observacoes,
    assinadoRgqEm: carimbo.assinadoEm,
    statusEsperado: rnc.status,
    statusDestino,
    // §9 · "cada assinatura". O desfecho vai para o detalhe porque é o que a
    // trilha precisa dizer sozinha; a senha, nunca.
    auditoria: await carimboAuditoria(
      sessao.id,
      AcaoAuditoria.VERIFICACAO_REGISTRADA,
      {
        rgq: sessao.nome,
        rgqUsername: sessao.username,
        desfecho: statusDestino,
        solucaoAdequada,
        dataReinspecao,
      },
    ),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 7. Revalidar: a lista ganha o status final e o detalhe troca a seção 3
  //    esmaecida pelo documento fechado.
  revalidatePath(ROTA_LISTA_RNC);
  revalidatePath(`/rnc/${entrada.rncId}`);
  return { ok: true };
}

/**
 * Cancela a RNC com justificativa (§6) — a outra saída do ciclo.
 *
 * **Não pede senha** (decisão 5). O que protege o ato é a justificativa
 * obrigatória mais a confirmação de irreversibilidade da tela.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o RGQ (§6 — cancelar é só dele).
 */
export async function cancelarRnc(
  entrada: EntradaCancelarRnc,
): Promise<ResultadoEncerramento> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar. O `strip` do schema descarta `status`/`canceladoPorId` forjados.
  const analise = cancelamentoSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { rncId, justificativa } = analise.data;

  // 3. Carregar com a visibilidade no `where`.
  const rnc = await obterRnc(sessao, rncId);
  if (!rnc) return { ok: false, mensagem: MSG_NAO_ENCONTRADA };

  // 4a. Guarda de ESTADO: §6 autoriza em "qualquer não encerrado", que é a
  //     partição do core. RNC já encerrada é resposta de formulário (T7.3) — e
  //     cancelar duas vezes trocaria a justificativa e o carimbo já gravados.
  if (!ehStatusEmAberto(rnc.status)) {
    return { ok: false, mensagem: MSG_ESTADO_CANCELAMENTO };
  }

  // 4b. Guarda de PAPEL **e** destino (T7.4).
  const statusDestino = destinoAutorizado(
    AcaoTransicao.CANCELAR,
    contextoDe(rnc, sessao),
    'Somente a Gestão da Qualidade pode cancelar uma RNC.',
  );

  // 5. Gravar. Quem cancelou e quando vêm do SERVIDOR, como
  //    `designadoPorId`/`designadoEm` na designação. Guarda otimista: o `in` da
  //    partição no `where` do `@rnc/db` recusa o que encerrou no meio do caminho.
  const confirmado = await cancelarRncDb({
    rncId,
    canceladoPorId: sessao.id,
    canceladoEm: new Date(),
    justificativaCancelamento: justificativa,
    statusDestino,
    // O **estado de origem** é a informação que o documento perde no ato: sem
    // ele não há como saber se a RNC foi cancelada antes ou depois de designada.
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RNC_CANCELADA, {
      canceladoPor: sessao.nome,
      canceladoPorUsername: sessao.username,
      statusAnterior: rnc.status,
      justificativa,
    }),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 6. Revalidar: a RNC sai das filas de pendência e o detalhe passa a mostrar a
  //    faixa de cancelamento com a justificativa.
  revalidatePath(ROTA_LISTA_RNC);
  revalidatePath(`/rnc/${rncId}`);
  return { ok: true };
}
