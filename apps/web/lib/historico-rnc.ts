import { AcaoAuditoria } from '@rnc/core';

/**
 * Linha do tempo do detalhe (escopo §5.8) — E8 · T8.2.
 *
 * §5.8 manda o detalhe mostrar *"histórico de alterações"* junto do documento,
 * sem restringir por perfil. Este módulo é a parte **pura** disso: dado o que
 * saiu do `LogAuditoria`, qual é a frase que a pessoa lê. Quem consulta — com a
 * regra de visibilidade no `where` — é `lib/consulta-auditoria.ts`.
 *
 * A divisão espelha a de E5 (`detalhe-rnc.ts` puro × `consulta-rnc.ts` com
 * Prisma) e existe pela mesma razão: o ambiente de teste é `node`, sem DOM, e
 * componente React não se testa aqui. Regra de leitura mora em `lib/`.
 *
 * Três decisões ficam presas neste arquivo:
 *
 * - **Fallback neutro para ação desconhecida**, como `rotuloStatus` (E5),
 *   `rotuloPapel` (E3) e `rotuloTipo`. O log é append-only: uma linha gravada por
 *   uma versão futura do sistema **não pode** derrubar a renderização do detalhe
 *   de uma RNC antiga. Nenhuma função daqui lança.
 * - **O `detalhe` é jsonb, e nada no banco garante o formato.** Toda leitura
 *   passa por guarda de tipo; forma inesperada vira lista vazia, não exceção.
 * - **A marca de "campo corrigido" vem do LOG, não de coluna nova.** A tela já
 *   carrega o histórico para desenhá-lo, então derivá-la custa zero consulta e
 *   mantém uma fonte só. (O caso de E7 foi o oposto: a justificativa do
 *   cancelamento **precisa** morar no documento, porque explica o estado.)
 */

/** Uma linha do log, como `lib/consulta-auditoria.ts` a devolve. */
export type EventoAuditoria = {
  id: string;
  acao: string;
  criadoEm: Date;
  /** jsonb — forma livre, e por isso sempre lido com guarda. */
  detalhe: unknown;
  usuario: { nome: string; username: string } | null;
};

/** Uma alteração já traduzida para leitura. */
export type AlteracaoLegivel = {
  campo: string;
  rotulo: string;
  antes: string;
  depois: string;
  /** A frase pronta — o componente só desenha. */
  texto: string;
};

/** Um item da linha do tempo. */
export type ItemLinhaDoTempo = {
  id: string;
  quando: Date;
  titulo: string;
  autor: string;
  alteracoes: AlteracaoLegivel[];
};

/**
 * Rótulo pt-BR de cada ação de §9.
 *
 * Os vinte e cinco membros de `AcaoAuditoria` (18 do RNC + 7 do RAC) estão aqui,
 * mas o mapa é `Partial<Record<…>>` de propósito: a chave que chega é uma
 * `string` do banco, não um membro do enum, e é o fallback que sustenta a
 * promessa de nunca lançar.
 */
const ROTULOS_ACAO: Partial<Record<string, string>> = {
  [AcaoAuditoria.LOGIN]: 'Entrada no sistema',
  [AcaoAuditoria.SENHA_ALTERADA]: 'Senha alterada pelo próprio usuário',

  [AcaoAuditoria.RNC_ABERTA]: 'RNC aberta e assinada pelo emitente',
  [AcaoAuditoria.RNC_DESIGNADA]: 'Responsável designado',
  [AcaoAuditoria.RNC_REDESIGNADA]: 'Responsável redesignado',
  [AcaoAuditoria.TRATATIVA_REGISTRADA]: 'Tratativa registrada e assinada',
  [AcaoAuditoria.VERIFICACAO_REGISTRADA]: 'Verificação de eficácia registrada',
  [AcaoAuditoria.RNC_CANCELADA]: 'RNC cancelada',
  [AcaoAuditoria.RNC_CORRIGIDA]: 'RNC corrigida após a assinatura',

  [AcaoAuditoria.USUARIO_CRIADO]: 'Usuário criado',
  [AcaoAuditoria.USUARIO_ALTERADO]: 'Usuário alterado',
  [AcaoAuditoria.USUARIO_INATIVADO]: 'Usuário inativado',
  [AcaoAuditoria.USUARIO_REATIVADO]: 'Usuário reativado',
  [AcaoAuditoria.SENHA_RESETADA]: 'Senha resetada pela Gestão da Qualidade',

  [AcaoAuditoria.SETOR_CRIADO]: 'Setor criado',
  [AcaoAuditoria.SETOR_RENOMEADO]: 'Setor renomeado',
  [AcaoAuditoria.SETOR_INATIVADO]: 'Setor inativado',
  [AcaoAuditoria.SETOR_REATIVADO]: 'Setor reativado',

  // Ciclo de vida do RAC (§9 do módulo) — E12 · T12.3. A abertura e a etapa 1
  // não assinam (§4 lista só duas assinaturas: a etapa 2, pelo responsável pelo
  // processo, e a verificação, pelo RGQ).
  [AcaoAuditoria.RAC_ABERTO]: 'RAC aberto',
  [AcaoAuditoria.RAC_ACAO_IMEDIATA_REGISTRADA]: 'Ação imediata e análise registradas',
  [AcaoAuditoria.RAC_TRATAMENTO_CONCLUIDO]: 'Tratamento concluído e assinado pelo responsável',
  [AcaoAuditoria.RAC_ACAO_CONCLUIDA]: 'Ação do plano de ação concluída',
  [AcaoAuditoria.RAC_VERIFICADO]: 'RAC verificado e encerrado pelo RGQ',
  [AcaoAuditoria.RAC_NOVA_ACAO]: 'RAC aberto como Nova Ação',
  [AcaoAuditoria.RAC_CANCELADO]: 'RAC cancelado',
};

/** O texto genérico do ramo de fallback: neutro, mas nunca vazio. */
const ROTULO_ACAO_PADRAO = 'Ação registrada';

/** Rótulo pt-BR da ação; fallback neutro para valor desconhecido (nunca lança). */
export function rotuloAcaoAuditoria(acao: string): string {
  return ROTULOS_ACAO[acao] ?? ROTULO_ACAO_PADRAO;
}

/**
 * Rótulo pt-BR de cada campo auditado.
 *
 * Os nomes seguem os do FOR 004, e não os das colunas: quem lê o histórico está
 * lendo o documento, não o schema.
 */
const ROTULOS_CAMPO: Partial<Record<string, string>> = {
  // Seção 1 — Emitente (§5.4)
  dataOcorrido: 'Data do ocorrido',
  tipos: 'Não conformidade identificada',
  terceiroEnvolvido: 'Cliente / fornecedor envolvido',
  descricao: 'Descrição',

  // Seção 2 — Tratativa (§5.5 e §5.6)
  responsavel: 'Responsável',
  responsavelId: 'Responsável (identificador)',
  responsavelSetor: 'Setor do responsável',
  disposicoes: 'Disposição',
  disposicaoOutro: 'Outra disposição',
  descricaoDisposicao: 'Descrição da disposição',
  dataResolucao: 'Data da resolução',

  // Seção 3 — Eficácia (§5.7)
  dataReinspecao: 'Data da reinspeção',
  numeroRacLegado: 'Nº da RAC',
  observacoes: 'Observações',

  // Cadastros (§5.9 e §5.10)
  nome: 'Nome',
  setorId: 'Setor',
  papel: 'Perfil',
  ativo: 'Situação',
};

/**
 * Rótulo pt-BR do campo; **o próprio nome** quando não conhecido.
 *
 * O fallback informa em vez de esconder: "disposicaoOutro" diz mais do que
 * "Campo". Mesma política de não lançar dos demais mapas.
 */
export function rotuloCampoAuditado(campo: string): string {
  return ROTULOS_CAMPO[campo] ?? campo;
}

/** Valor ausente na tela — texto, nunca string vazia. */
const VALOR_VAZIO = '—';

/** Autor ausente — a relação é obrigatória no schema, mas `select` pode falhar. */
const AUTOR_DESCONHECIDO = 'Usuário desconhecido';

/** O valor de uma alteração como texto legível. */
function formatarValor(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return VALOR_VAZIO;
  if (Array.isArray(valor)) {
    return valor.length === 0 ? VALOR_VAZIO : valor.map((item) => String(item)).join(' · ');
  }
  if (typeof valor === 'boolean') return valor ? 'Sim' : 'Não';
  return String(valor);
}

/** O `detalhe` como objeto, ou `{}` — jsonb não garante formato nenhum. */
function detalheDe(evento: EventoAuditoria): Record<string, unknown> {
  const detalhe = evento.detalhe;
  if (detalhe === null || typeof detalhe !== 'object' || Array.isArray(detalhe)) {
    return {};
  }
  return detalhe as Record<string, unknown>;
}

/** As alterações do evento, já traduzidas. Lista vazia é resposta legítima. */
function alteracoesDe(evento: EventoAuditoria): AlteracaoLegivel[] {
  const bruta = detalheDe(evento).alteracoes;
  if (!Array.isArray(bruta)) return [];

  const legiveis: AlteracaoLegivel[] = [];

  for (const item of bruta) {
    if (item === null || typeof item !== 'object') continue;

    const { campo, antes, depois } = item as {
      campo?: unknown;
      antes?: unknown;
      depois?: unknown;
    };
    if (typeof campo !== 'string') continue;

    const rotulo = rotuloCampoAuditado(campo);
    const textoAntes = formatarValor(antes);
    const textoDepois = formatarValor(depois);

    legiveis.push({
      campo,
      rotulo,
      antes: textoAntes,
      depois: textoDepois,
      texto: `${rotulo}: de ${textoAntes} para ${textoDepois}`,
    });
  }

  return legiveis;
}

/** O título do item: a ação e, quando o detalhe o traz, o número da RNC. */
function tituloDe(evento: EventoAuditoria): string {
  const rotulo = rotuloAcaoAuditoria(evento.acao);
  const numero = detalheDe(evento).numero;

  return typeof numero === 'string' && numero !== ''
    ? `${rotulo} (${numero})`
    : rotulo;
}

/**
 * A linha do tempo do documento, do mais antigo para o mais novo.
 *
 * A ordem é a mesma da lista de RNC (§5.2): o documento se lê de cima para
 * baixo, na ordem em que aconteceu. A consulta já pede `criadoEm: 'asc'`, e a
 * ordenação aqui é a rede que impede um `findMany` sem `orderBy` de virar caos —
 * o Postgres devolve na ordem física, que muda com o vacuum.
 *
 * Lista vazia é resposta legítima: RNC anterior a E8 não tem log, o log **não é
 * retroativo**, e inventar eventos a partir dos carimbos do documento seria
 * fabricar trilha.
 */
export function linhaDoTempo(
  eventos: readonly EventoAuditoria[],
): ItemLinhaDoTempo[] {
  return [...eventos]
    .sort((a, b) => a.criadoEm.getTime() - b.criadoEm.getTime())
    .map((evento) => ({
      id: evento.id,
      quando: evento.criadoEm,
      titulo: tituloDe(evento),
      autor: evento.usuario?.nome?.trim() || AUTOR_DESCONHECIDO,
      alteracoes: alteracoesDe(evento),
    }));
}

/**
 * Os campos que já foram corrigidos nesta RNC, sem repetição — E8 · T8.3.
 *
 * É daqui que sai a marca "corrigido" das seções do detalhe. Só eventos
 * `RNC_CORRIGIDA` contam: designação e tratativa **preenchem** o documento pelo
 * fluxo normal, e marcá-las acusaria adulteração onde não houve — a marca
 * perderia o sentido justamente onde ela importa (§3).
 *
 * Corrigir o mesmo campo duas vezes não põe duas marcas: a marca diz "este campo
 * foi corrigido", não quantas vezes.
 */
export function camposCorrigidos(eventos: readonly EventoAuditoria[]): string[] {
  const campos = new Set<string>();

  for (const evento of eventos) {
    if (evento.acao !== AcaoAuditoria.RNC_CORRIGIDA) continue;
    for (const alteracao of alteracoesDe(evento)) {
      campos.add(alteracao.campo);
    }
  }

  return [...campos];
}
