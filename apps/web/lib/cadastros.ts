import { Papel } from '@rnc/core';

/**
 * Helpers das telas de cadastro administrativo (E3).
 *
 * Funções puras — sem React, sem DOM — para serem testáveis no env `node` dos
 * três pacotes. O mapa de rótulos morava inline em `app/(app)/layout.tsx`, com
 * um comentário dizendo que E3 o promoveria para `lib/`; é o que acontece aqui,
 * e agora ele é usado pelo cabeçalho, pela tabela de usuários e pelo formulário
 * a partir de uma definição única.
 *
 * Mesma política de fallback do `lib/status-rnc.ts`: valor inesperado vindo do
 * banco não pode quebrar a renderização, então nada aqui lança.
 */

const ROTULOS_PAPEL: Record<Papel, string> = {
  [Papel.COMUM]: 'Usuário comum',
  [Papel.LIDER_SETOR]: 'Líder de setor',
  [Papel.RGQ]: 'Gestão da Qualidade',
};

/**
 * Rótulo neutro para perfil desconhecido.
 *
 * Deliberadamente NÃO se parece com nenhum dos três perfis reais: mostrar
 * alguém como "Gestão da Qualidade" por acidente seria pior do que admitir que
 * o valor não foi reconhecido.
 */
const ROTULO_PAPEL_PADRAO = 'Perfil desconhecido';

/** Rótulo pt-BR do perfil (escopo §2); fallback neutro para valor desconhecido. */
export function rotuloPapel(papel: Papel): string {
  return ROTULOS_PAPEL[papel] ?? ROTULO_PAPEL_PADRAO;
}

/**
 * Perfis que o RGQ pode atribuir na tela de usuários (escopo §5.9).
 *
 * Derivado do enum, não reescrito à mão: um perfil novo em `@rnc/core` aparece
 * automaticamente no seletor em vez de sumir em silêncio.
 */
export const PAPEIS_SELECIONAVEIS: readonly Papel[] = Object.values(Papel);

/** Setor como as telas de cadastro o consomem. */
export type OpcaoSetor = {
  id: string;
  nome: string;
  ativo: boolean;
};

/**
 * Opções do seletor de setor.
 *
 * Backlog T3.3: "inativos somem das seleções" — um setor desativado não pode
 * ser oferecido para vínculos novos.
 *
 * **Com uma exceção:** o setor atual do usuário sendo editado continua na lista
 * mesmo inativo. Sem isso o formulário de edição não conseguiria representar o
 * valor corrente, o `Select` abriria vazio e o RGQ trocaria o setor de alguém
 * sem querer só por abrir a tela. O setor entra marcado como inativo, para a
 * tela poder sinalizar — ele não vira uma opção normal.
 *
 * @param ativos Setores vindos do banco (o filtro de `ativo` é feito aqui).
 * @param atual Setor atual do usuário em edição; ausente na criação.
 */
export function opcoesSetor(
  ativos: readonly OpcaoSetor[],
  atual?: OpcaoSetor | null,
): OpcaoSetor[] {
  const opcoes = ativos.filter((setor) => setor.ativo);

  if (!atual) return opcoes;

  // Já está na lista (caso comum: o setor atual continua ativo). Reacrescentar
  // duplicaria a opção e o `Select` renderizaria a mesma linha duas vezes.
  if (opcoes.some((setor) => setor.id === atual.id)) return opcoes;

  return [...opcoes, atual];
}
