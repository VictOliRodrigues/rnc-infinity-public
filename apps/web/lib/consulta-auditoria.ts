import { whereVisibilidade, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

import type { EventoAuditoria } from './historico-rnc';

/**
 * **Toda** leitura de `LogAuditoria` do sistema (E8 · T8.2).
 *
 * Nenhuma página, componente ou action consulta `prisma.logAuditoria`
 * diretamente — quem lê a trilha passa por aqui. É a mesma invariante que
 * `lib/consulta-rnc.ts` sustenta para `prisma.rnc` desde E5, e pelo mesmo
 * motivo: torna "visibilidade aplicada sem exceção" (§5.2) verificável por uma
 * busca de texto, em vez de por leitura atenta de cada tela nova.
 *
 * **Quem enxerga a RNC enxerga a trilha dela** (decisão do plano de E8). §5.8 põe
 * o histórico dentro do detalhe sem qualificar perfil, e a regra de visibilidade
 * já é o filtro do documento inteiro. Não é "o RGQ vê tudo e os outros veem
 * menos": é a **mesma** regra, aplicada a mais uma tabela.
 *
 * A consequência prática é o filtro de **relação**:
 *
 * ```ts
 * where: { rnc: { is: { AND: [whereVisibilidade(sessao), { id: rncId }] } } }
 * ```
 *
 * Três coisas que esse `where` resolve de uma vez:
 *
 * 1. A regra fica **no banco**, nunca filtrada em memória.
 * 2. Linhas com `rncId: null` — login, criação de usuário, renomeação de setor —
 *    **nunca** aparecem no histórico de RNC nenhuma, porque `is` não casa com
 *    relação ausente. Sem isso, o detalhe de uma RNC mostraria os logins do
 *    sistema inteiro.
 * 3. RNC invisível devolve lista vazia em vez de vazar a existência do
 *    documento — a mesma política de `obterRnc` + `notFound()`.
 *
 * A **sessão vem por parâmetro**, não de `next/headers`: mantém a função
 * testável sem request e deixa a página decidir o que fazer sem sessão.
 */

/**
 * Campos trazidos por linha do histórico.
 *
 * `select` explícito, e não `include`: `include: { usuario: true }` traria a
 * linha inteira de `Usuario` — com `senhaHash` — para dentro do payload do
 * Server Component. Só `nome` e `username`, que é o que o histórico exibe.
 */
const SELECAO_HISTORICO = {
  id: true,
  acao: true,
  criadoEm: true,
  detalhe: true,
  usuario: { select: { nome: true, username: true } },
} as const;

/**
 * A trilha desta RNC, do mais antigo para o mais novo.
 *
 * Lista vazia é resposta legítima em três casos que a tela trata igual: a RNC
 * não existe, ela não é visível para esta pessoa, ou ela é **anterior a E8** e
 * simplesmente não tem log. O log não é retroativo, e fingir que é seria pior
 * que não ter.
 */
export async function listarHistoricoDaRnc(
  sessao: UsuarioSessao,
  rncId: string,
): Promise<EventoAuditoria[]> {
  return prisma.logAuditoria.findMany({
    // A visibilidade entra pelo filtro de RELAÇÃO — ver nota do módulo. O `id`
    // é mais um ramo do `AND`, nunca o substituto da regra.
    where: { rnc: { is: { AND: [whereVisibilidade(sessao), { id: rncId }] } } },
    orderBy: { criadoEm: 'asc' },
    select: SELECAO_HISTORICO,
  });
}
