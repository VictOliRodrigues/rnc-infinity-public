import { TipoNaoConformidade } from '@rnc/core';

/**
 * Mapeamento de `TipoNaoConformidade` para a UI (escopo §5.4).
 *
 * Promovido de dentro de `app/(app)/rnc/abertura/form-abertura.tsx` em E5, como
 * o próprio comentário daquele arquivo previa — e pelo mesmo caminho que
 * `rotuloPapel` já percorreu (nasceu em `(app)/layout.tsx`, E3 o trouxe para
 * `lib/cadastros.ts`). O gatilho é a lista: a coluna "Tipo" (§5.2) e o filtro de
 * tipo precisam do MESMO rótulo que a abertura mostra, e um mapa preso dentro de
 * um Client Component não pode ser reutilizado por um Server Component.
 *
 * Funções puras — sem React, sem DOM — para serem testáveis no env `node`.
 *
 * Mesma política de fallback de `lib/status-rnc.ts` e `lib/cadastros.ts`: valor
 * inesperado vindo do banco não pode quebrar a renderização, então nada aqui
 * lança.
 */

const ROTULOS_TIPO: Record<TipoNaoConformidade, string> = {
  [TipoNaoConformidade.PRODUTO_SERVICO]: 'Produto/Serviço',
  [TipoNaoConformidade.PROVEDORES_EXTERNOS]: 'Provedores Externos',
  [TipoNaoConformidade.RECLAMACAO_CLIENTES]: 'Reclamação de Clientes',
  [TipoNaoConformidade.FALHA_PROCESSOS_INTERNOS]: 'Falha de Processos Internos',
};

const ROTULO_TIPO_PADRAO = 'Tipo desconhecido';

/** Rótulo pt-BR do tipo de não conformidade; fallback neutro para valor desconhecido. */
export function rotuloTipo(tipo: TipoNaoConformidade): string {
  return ROTULOS_TIPO[tipo] ?? ROTULO_TIPO_PADRAO;
}

/**
 * Tipos oferecidos na marcação da abertura e no filtro da lista.
 *
 * Derivado do enum, não reescrito à mão (como `PAPEIS_SELECIONAVEIS`): um tipo
 * novo em `@rnc/core` aparece nas duas telas em vez de sumir em silêncio numa
 * delas. A ordem do enum é a ordem do formulário em papel (FOR 004).
 */
export const TIPOS_SELECIONAVEIS: readonly TipoNaoConformidade[] =
  Object.values(TipoNaoConformidade);

/**
 * Rótulos de uma RNC com múltiplos tipos marcados, para a coluna "Tipo" da lista.
 *
 * Devolve array (e não string pronta) para a tela decidir a separação — a lista
 * usa vírgula, o detalhe empilha. RNC sem tipo nenhum devolve `[]`, e quem
 * renderiza mostra o traço.
 */
export function rotulosDosTipos(
  tipos: readonly TipoNaoConformidade[] | null | undefined,
): string[] {
  return (tipos ?? []).map(rotuloTipo);
}
