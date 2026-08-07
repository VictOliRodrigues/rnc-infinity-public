import { Disposicao } from '@rnc/core';

/**
 * Mapeamento de `Disposicao` para a UI (escopo §5.6).
 *
 * Nasce em E5 porque a **seção 2 do detalhe** (T5.4 — "três seções em leitura")
 * precisa exibir as disposições marcadas, e o detalhe é Server Component. Já
 * nasce em `lib/` em vez de inline no componente: foi exatamente o caminho de
 * ida e volta que `rotuloTipo` percorreu (mapa dentro do formulário de abertura
 * em E4, promovido para cá em E5 quando a lista precisou dos mesmos textos), e
 * o formulário de tratativa de **E6** vai precisar destes mesmos rótulos.
 *
 * Mesma política de fallback de `lib/status-rnc.ts`: valor inesperado vindo do
 * banco não pode quebrar a renderização, então nada aqui lança.
 */

const ROTULOS_DISPOSICAO: Record<Disposicao, string> = {
  [Disposicao.CORRECAO]: 'Correção da Não Conformidade',
  [Disposicao.DEVOLUCAO_FORNECEDOR]: 'Devolução ao Fornecedor',
  [Disposicao.RETORNO_SUSPENSAO_SERVICOS]: 'Retorno ou Suspensão dos Serviços',
  [Disposicao.INFORMACAO_CLIENTE]: 'Informação ao Cliente',
  [Disposicao.OUTRO]: 'Outro',
};

const ROTULO_DISPOSICAO_PADRAO = 'Disposição desconhecida';

/** Rótulo pt-BR da disposição; fallback neutro para valor desconhecido. */
export function rotuloDisposicao(disposicao: Disposicao): string {
  return ROTULOS_DISPOSICAO[disposicao] ?? ROTULO_DISPOSICAO_PADRAO;
}

/**
 * Disposições oferecidas na marcação da tratativa (E6).
 *
 * Derivada do enum, como `TIPOS_SELECIONAVEIS` e `PAPEIS_SELECIONAVEIS`.
 */
export const DISPOSICOES_SELECIONAVEIS: readonly Disposicao[] = Object.values(Disposicao);
