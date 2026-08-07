/**
 * Duração da sessão — aritmética pura do vencimento (T2.1).
 *
 * Escopo §9: "sessão expira em 8 horas de **inatividade**". Isso não é idade
 * absoluta: cada acesso empurra o vencimento para frente. A consequência de
 * projeto é que `expiraEm` recebe o instante do acesso (não o do login) e
 * devolve o novo prazo; quem reemite o cookie a cada navegação é o middleware
 * da web (`apps/web/middleware.ts` — renovação deslizante), porque Server
 * Components não podem gravar cookie no App Router.
 *
 * Nada aqui lê o relógio: `agora` é sempre injetado. É o que torna a regra
 * testável sem mock de tempo e independente do fuso do host.
 */

/** 8 horas em milissegundos (escopo §9). */
export const DURACAO_SESSAO_MS = 8 * 60 * 60 * 1000;

/**
 * Instante em que a sessão vence se não houver mais nenhum acesso.
 *
 * @param agora Instante do acesso — injetado, nunca lido do relógio aqui.
 */
export function expiraEm(agora: Date): Date {
  return new Date(agora.getTime() + DURACAO_SESSAO_MS);
}

/**
 * `true` quando a sessão já não vale mais.
 *
 * Duas decisões de borda, ambas na direção de negar:
 *
 * - **Vencimento ausente** (`undefined`/`null`) conta como expirada. Um token
 *   sem `exp` seria uma sessão eterna; "na dúvida, não deixa entrar".
 * - **Exatamente no vencimento** já expirou (`agora >= exp`). O prazo é
 *   meio-aberto: vale até o instante anterior ao vencimento, não até ele.
 *
 * @param exp Vencimento como `Date` ou epoch em milissegundos.
 * @param agora Instante de referência — injetado.
 */
export function sessaoExpirada(
  exp: Date | number | undefined | null,
  agora: Date,
): boolean {
  if (exp === undefined || exp === null) return true;

  const vencimento = exp instanceof Date ? exp.getTime() : exp;
  if (Number.isNaN(vencimento)) return true;

  return agora.getTime() >= vencimento;
}
