/**
 * Ações contextuais do RAC — a matriz de permissões do §9 do módulo como
 * predicado. E11 entregou o tratamento (`TRATAR`/`CONCLUIR`); a **E12** faz a
 * matriz crescer na MESMA tabela (verificar, cancelar, marcar ação concluída).
 *
 * **Espelha `estado/acoes.ts` do RNC de propósito, não o generaliza.** Os dois
 * domínios divergem (o RAC trata em duas etapas, tem o eixo das ações na
 * visibilidade e não tem "emitente"), e amarrá-los num tipo só faria uma mudança
 * no RNC vazar para o RAC. A duplicação é intencional, como as duas formas da
 * visibilidade.
 *
 * | Estado                   | RGQ                  | Resp. processo | Resp. de ação   |
 * |--------------------------|----------------------|----------------|-----------------|
 * | `ABERTO`                 | `CANCELAR`           | `TRATAR`       | —               |
 * | `EM_TRATAMENTO`          | `CANCELAR`           | `CONCLUIR`     | `CONCLUIR_ACAO` |
 * | `AGUARDANDO_VERIFICACAO` | `VERIFICAR`,`CANCELAR` | —            | —               |
 * | encerrados (3)           | —                    | —              | —               |
 *
 * O que a tabela fixa:
 *
 * - **Autorização por PESSOA, não por papel, onde a matriz do RNC também é.**
 *   `TRATAR`/`CONCLUIR` olham `ehResponsavelProcesso`; `CONCLUIR_ACAO` olha
 *   `ehResponsavelAcao` (o eixo das ações do plano). Só `VERIFICAR`/`CANCELAR`
 *   são `soRgq`.
 * - **`CONCLUIR_ACAO` é ação, não transição** (muda `RacAcao.concluida`, não
 *   `Rac.status`), exatamente como `CORRIGIR` no RNC. Ela mora aqui, na matriz de
 *   ações, mas **fica fora** de `AcaoTransicaoRac` (ver `transicao-rac.ts`).
 * - **Estado terminal não oferece ação de fluxo** — sem reabertura (§4). Reprovar
 *   na verificação **encadeia** uma Nova Ação (novo RAC), não reabre este.
 *
 * `acoesDisponiveisRac` e `podeExecutarRac` são **duas leituras da mesma tabela**,
 * e não uma chamando a outra: a UI monta os botões com a primeira, a action
 * autoriza com a segunda. Divergir seria permitir o que a tela esconde.
 *
 * Valores puros: sem sessão, sem banco, sem relógio.
 */

import { Papel, StatusRac } from '../enums';

/**
 * As ações que a UI oferece sobre um RAC. Const object + type derivado — mesma
 * forma dos enums do core e de `AcaoRnc`.
 *
 * **Cinco membros** depois da E12. `VERIFICAR` (UI) se desdobra em
 * `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ` em `transicao-rac.ts`, como no RNC — a
 * matriz de ações vê **um** `VERIFICAR`, e a UI oferece um botão.
 */
export const AcaoRac = {
  /** Etapa 1 do tratamento: ação imediata + análise (§7.2). `ABERTO → EM_TRATAMENTO`. */
  TRATAR: 'TRATAR',
  /** Etapa 2: causa raiz + corretivas + desdobramentos + assinatura. `EM_TRATAMENTO → AGUARDANDO_VERIFICACAO`. */
  CONCLUIR: 'CONCLUIR',
  /** Verificação e encerramento pelo RGQ (§7.3, campo 10). `AGUARDANDO_VERIFICACAO → encerrado`. */
  VERIFICAR: 'VERIFICAR',
  /** Cancelamento pelo RGQ com justificativa (§9). Qualquer não encerrado → `CANCELADO`. */
  CANCELAR: 'CANCELAR',
  /**
   * Marcar uma linha do plano como concluída (§7.4) — **ação, não transição**:
   * muda `RacAcao.concluida`, não `Rac.status`. Autorizada pelo responsável da
   * ação (`ehResponsavelAcao`), como `CORRIGIR` no RNC não muda o status.
   */
  CONCLUIR_ACAO: 'CONCLUIR_ACAO',
} as const;
export type AcaoRac = (typeof AcaoRac)[keyof typeof AcaoRac];

/**
 * O que a decisão observa: o papel de quem pergunta, o estado do RAC, se essa
 * pessoa é o **responsável pelo processo** designado e se é **responsável por
 * alguma ação** do plano ainda em aberto.
 *
 * Os dois eixos de pessoa são calculados por quem chama
 * (`rac.responsavelProcessoId === sessao.id`; `rac.acoes.some(...)`) e não
 * deduzidos do papel — é o que autoriza o tratamento e a conclusão de ação pela
 * pessoa, como `TRATAR` no RNC.
 */
export type ContextoAcaoRac = {
  papel: Papel;
  status: StatusRac;
  ehResponsavelProcesso: boolean;
  ehResponsavelAcao: boolean;
};

/** Uma linha da matriz: a ação e a condição que a libera naquele estado. */
type RegraAcaoRac = {
  acao: AcaoRac;
  exige: (ctx: ContextoAcaoRac) => boolean;
};

/** As transições do tratamento são autorizadas pela pessoa designada ao processo. */
const soResponsavelProcesso = (ctx: ContextoAcaoRac): boolean => ctx.ehResponsavelProcesso;

/** Marcar ação concluída é autorizado pelo responsável daquela ação (o eixo das ações). */
const soResponsavelAcao = (ctx: ContextoAcaoRac): boolean => ctx.ehResponsavelAcao;

/** Verificar e cancelar são do RGQ, e só dele (§9). */
const soRgq = (ctx: ContextoAcaoRac): boolean => ctx.papel === Papel.RGQ;

/**
 * A matriz §9, por status. Exaustiva por tipo (`Record<StatusRac, …>`): um status
 * novo sem linha aqui quebra a compilação em vez de herdar por acidente as ações
 * de outro estado.
 *
 * Ordem de exibição: a ação **principal** primeiro, depois `CONCLUIR_ACAO` (do
 * plano) e por fim `CANCELAR` — as que não fazem o documento avançar por sua
 * conta, como no RNC (`CANCELAR`/`CORRIGIR` por último).
 */
const MATRIZ_RAC: Record<StatusRac, readonly RegraAcaoRac[]> = {
  [StatusRac.ABERTO]: [
    { acao: AcaoRac.TRATAR, exige: soResponsavelProcesso },
    { acao: AcaoRac.CANCELAR, exige: soRgq },
  ],
  [StatusRac.EM_TRATAMENTO]: [
    { acao: AcaoRac.CONCLUIR, exige: soResponsavelProcesso },
    { acao: AcaoRac.CONCLUIR_ACAO, exige: soResponsavelAcao },
    { acao: AcaoRac.CANCELAR, exige: soRgq },
  ],
  [StatusRac.AGUARDANDO_VERIFICACAO]: [
    { acao: AcaoRac.VERIFICAR, exige: soRgq },
    { acao: AcaoRac.CANCELAR, exige: soRgq },
  ],
  // Sem reabertura (§4 do módulo): nenhuma ação de fluxo. Reprovar encadeia uma
  // Nova Ação (novo RAC), não reabre este. Diferente do RNC, o RAC **não** tem
  // correção pós-assinatura (fora do escopo do E12).
  [StatusRac.ENCERRADO_EFICAZ]: [],
  [StatusRac.ENCERRADO_INEFICAZ]: [],
  [StatusRac.CANCELADO]: [],
};

/** As regras do estado, ou lista vazia se o status vier fora do enum. */
function regrasDo(status: StatusRac): readonly RegraAcaoRac[] {
  return MATRIZ_RAC[status] ?? [];
}

/**
 * As ações que esta pessoa pode executar neste RAC agora, na ordem de exibição.
 *
 * Lista vazia é resposta legítima e frequente: quem só enxerga o documento não
 * age sobre ele.
 */
export function acoesDisponiveisRac(ctx: ContextoAcaoRac): AcaoRac[] {
  return regrasDo(ctx.status)
    .filter((regra) => regra.exige(ctx))
    .map((regra) => regra.acao);
}

/** A mesma matriz consultada pontualmente — para autorizar uma ação específica. */
export function podeExecutarRac(acao: AcaoRac, ctx: ContextoAcaoRac): boolean {
  return regrasDo(ctx.status).some((regra) => regra.acao === acao && regra.exige(ctx));
}
