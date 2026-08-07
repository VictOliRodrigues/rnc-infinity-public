import { FormaDeteccao } from '@rnc/core';

/**
 * Mapeamento de `FormaDeteccao` para a UI (§7.1 do módulo) — rótulos pt-BR do
 * FOR 005. Espelha `lib/tipos-rnc.ts`: mapa puro com fallback neutro e a lista
 * derivada do enum (`FORMAS_SELECIONAVEIS`), para uma forma nova aparecer nas
 * telas em vez de sumir em silêncio.
 */

const ROTULOS_FORMA: Record<FormaDeteccao, string> = {
  [FormaDeteccao.AUDITORIA_INTERNA]: 'Auditoria Interna',
  [FormaDeteccao.AUDITORIA_EXTERNA]: 'Auditoria Externa',
  [FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES]: 'Registro de Saídas Não Conformes',
  [FormaDeteccao.ANALISE_DESEMPENHO]: 'Análise de Desempenho',
  [FormaDeteccao.PROCESSO]: 'Processo',
  [FormaDeteccao.OUTROS]: 'Outros',
};

const ROTULO_FORMA_PADRAO = 'Forma desconhecida';

/** Rótulo pt-BR da forma de detecção; fallback neutro para valor desconhecido. */
export function rotuloFormaDeteccao(forma: FormaDeteccao): string {
  return ROTULOS_FORMA[forma] ?? ROTULO_FORMA_PADRAO;
}

/**
 * As formas oferecidas na abertura e no filtro da lista — a ordem do enum é a do
 * FOR 005. Derivada do enum, não reescrita à mão.
 */
export const FORMAS_SELECIONAVEIS: readonly FormaDeteccao[] = Object.values(FormaDeteccao);
