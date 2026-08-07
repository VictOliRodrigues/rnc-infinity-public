/**
 * Ações contextuais (E5 · T5.4) — a matriz de permissões do escopo §6 como
 * predicado.
 *
 * Até aqui a matriz existia só em prosa nos reference docs, aplicada caso a caso
 * dentro de cada action (`exigirPapelNaSessao`). Nada respondia à pergunta que a
 * tela de detalhe (§5.8) precisa fazer: *"que ações esta pessoa tem nesta RNC
 * agora"*.
 *
 * | Estado                   | RGQ                                    | Responsável designado | Comum / Líder |
 * |--------------------------|----------------------------------------|-----------------------|---------------|
 * | `ABERTA`                 | `DESIGNAR`, `CANCELAR`, `CORRIGIR`     | —                     | —             |
 * | `EM_TRATATIVA`           | `REDESIGNAR`, `CANCELAR`, `CORRIGIR` (+ `TRATAR` se for o responsável) | `TRATAR` | — |
 * | `AGUARDANDO_VERIFICACAO` | `VERIFICAR`, `CANCELAR`, `CORRIGIR`    | —                     | —             |
 * | encerrados (3)           | `CORRIGIR`                             | —                     | —             |
 *
 * Três coisas que a tabela fixa:
 *
 * - **Líder de setor nunca ganha ação.** §6 é literal: ele "só ganha
 *   visibilidade". Quem trata é a **pessoa** designada — o líder designado trata
 *   por ser a pessoa, não por ser líder.
 * - **Estado terminal não aceita ação DE FLUXO**, nem do RGQ: cancelar exige
 *   "não encerrado" e não existe reabertura (§3). A exceção é `CORRIGIR`, e ela
 *   vem de §6: o estado exigido para *"editar após assinatura"* é literalmente
 *   **qualquer**. É justamente na RNC encerrada que a correção importa — não
 *   sobra nenhum outro caminho de escrita, e um erro de digitação seria eterno.
 * - **O RGQ não preenche tratativa alheia.** Ele redesigna; quem assina a seção 2
 *   é o responsável (§4 — a assinatura é pessoal).
 *
 * **Esta tabela é a base de `transicao()` (E7 · T7.4), que já existe e mora ao
 * lado** (`estado/transicao.ts`). Aqui se responde "que botão aparece"; lá se
 * responde "que estado resulta" — e `transicao` **consome `podeExecutar`** em
 * vez de reescrever a guarda: cada `AcaoTransicao` declara a ação de UI que a
 * governa e o destino, e a autorização volta para cá. Mexer nesta matriz muda o
 * que a tela mostra **e** o que o servidor autoriza, de uma vez só.
 *
 * A ação de UI `VERIFICAR` continua sendo **uma só**; é `transicao` que a
 * desdobra em `VERIFICAR_EFICAZ` / `VERIFICAR_INEFICAZ` conforme a resposta de
 * "solução adequada" (§5.7) — o desdobramento é do destino, não do menu.
 *
 * `acoesDisponiveis` e `podeExecutar` são **duas leituras da mesma tabela**, e
 * não uma chamando a outra: a UI usa a primeira para montar os botões, a action
 * usará a segunda para autorizar. Divergir seria permitir o que a tela esconde.
 *
 * Valores puros: sem sessão, sem banco, sem relógio.
 */

import { Papel, StatusRnc } from '../enums';

/**
 * As ações que a UI oferece sobre uma RNC. Const object + type derivado — mesma
 * forma dos enums do core.
 */
export const AcaoRnc = {
  DESIGNAR: 'DESIGNAR',
  REDESIGNAR: 'REDESIGNAR',
  TRATAR: 'TRATAR',
  /** Uma só na UI; `transicao()` a desdobra em eficaz/ineficaz (E7 · T7.4). */
  VERIFICAR: 'VERIFICAR',
  CANCELAR: 'CANCELAR',
  /**
   * Correção pós-assinatura pelo RGQ (§3 e §6) — E8 · T8.3.
   *
   * **A única ação da matriz que não é transição.** Corrigir não muda `status`:
   * conserta o conteúdo de um campo já assinado, com justificativa obrigatória e
   * registro no log. Por isso `AcaoTransicao` continua com seis membros e
   * `TRANSICOES` não ganhou linha — acrescentar uma faria a correção **gravar
   * `status`**, que é a reabertura pela porta dos fundos que §3 proíbe.
   */
  CORRIGIR: 'CORRIGIR',
} as const;
export type AcaoRnc = (typeof AcaoRnc)[keyof typeof AcaoRnc];

/**
 * O que a decisão observa: o papel de quem pergunta, o estado do documento e se
 * essa pessoa é o responsável designado.
 *
 * `ehResponsavel` é calculado por quem chama (`rnc.responsavelId === sessao.id`)
 * e não deduzido do papel — é exatamente a distinção que separa os casos do
 * líder designado e do líder qualquer.
 */
export type ContextoAcao = {
  papel: Papel;
  status: StatusRnc;
  ehResponsavel: boolean;
};

/** Uma linha da matriz: a ação e a condição que a libera naquele estado. */
type RegraAcao = {
  acao: AcaoRnc;
  exige: (ctx: ContextoAcao) => boolean;
};

const soRgq = (ctx: ContextoAcao): boolean => ctx.papel === Papel.RGQ;
const soResponsavel = (ctx: ContextoAcao): boolean => ctx.ehResponsavel;

/**
 * A matriz §6, por status. Exaustiva por tipo (`Record<StatusRnc, …>`): um
 * status novo sem linha aqui quebra a compilação em vez de herdar por acidente
 * as ações de outro estado.
 *
 * A ordem dentro de cada estado é a ordem em que os botões aparecem na tela — a
 * ação principal primeiro, depois `CANCELAR` e, por último, `CORRIGIR`: as duas
 * que não fazem o documento avançar.
 */
const MATRIZ: Record<StatusRnc, readonly RegraAcao[]> = {
  [StatusRnc.ABERTA]: [
    { acao: AcaoRnc.DESIGNAR, exige: soRgq },
    { acao: AcaoRnc.CANCELAR, exige: soRgq },
    { acao: AcaoRnc.CORRIGIR, exige: soRgq },
  ],
  [StatusRnc.EM_TRATATIVA]: [
    { acao: AcaoRnc.TRATAR, exige: soResponsavel },
    { acao: AcaoRnc.REDESIGNAR, exige: soRgq },
    { acao: AcaoRnc.CANCELAR, exige: soRgq },
    { acao: AcaoRnc.CORRIGIR, exige: soRgq },
  ],
  [StatusRnc.AGUARDANDO_VERIFICACAO]: [
    { acao: AcaoRnc.VERIFICAR, exige: soRgq },
    { acao: AcaoRnc.CANCELAR, exige: soRgq },
    { acao: AcaoRnc.CORRIGIR, exige: soRgq },
  ],
  // Sem reabertura (§3): nenhuma ação **de fluxo**, para ninguém. `CORRIGIR` é a
  // exceção de §6 — "editar após assinatura | RGQ | qualquer" —, e é aqui que
  // ela mais importa: encerrada, a RNC não tem outro caminho de escrita.
  [StatusRnc.ENCERRADA_EFICAZ]: [{ acao: AcaoRnc.CORRIGIR, exige: soRgq }],
  [StatusRnc.ENCERRADA_INEFICAZ]: [{ acao: AcaoRnc.CORRIGIR, exige: soRgq }],
  [StatusRnc.CANCELADA]: [{ acao: AcaoRnc.CORRIGIR, exige: soRgq }],
};

/** As regras do estado, ou lista vazia se o status vier fora do enum. */
function regrasDo(status: StatusRnc): readonly RegraAcao[] {
  return MATRIZ[status] ?? [];
}

/**
 * As ações que esta pessoa pode executar nesta RNC agora, na ordem de exibição.
 *
 * Lista vazia é resposta legítima e frequente: quem só enxerga o documento não
 * age sobre ele.
 */
export function acoesDisponiveis(ctx: ContextoAcao): AcaoRnc[] {
  return regrasDo(ctx.status)
    .filter((regra) => regra.exige(ctx))
    .map((regra) => regra.acao);
}

/** A mesma matriz consultada pontualmente — para autorizar uma ação específica. */
export function podeExecutar(acao: AcaoRnc, ctx: ContextoAcao): boolean {
  return regrasDo(ctx.status).some((regra) => regra.acao === acao && regra.exige(ctx));
}
