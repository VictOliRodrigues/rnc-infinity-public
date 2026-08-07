/**
 * Bloqueio por tentativas — a regra pura (T2.4).
 *
 * Escopo §5.1 e §9: **5 falhas em 15 minutos** bloqueiam o login; §4 estende o
 * mesmo bloqueio ao modal de assinatura. Só a REGRA mora aqui. O armazenamento
 * (um `Map` em memória do processo) fica em `apps/web/lib/rate-limit.ts`, e as
 * chaves são separadas por identidade — `login:<username>` e
 * `assinatura:<usuarioId>`: errar o login de alguém não pode travar a
 * assinatura de quem já está dentro.
 *
 * A separação existe para que trocar o armazenamento (Redis, tabela) um dia não
 * mexa em uma linha desta regra — e para que ela seja testável sem mock e sem
 * relógio: `agora` é sempre injetado.
 *
 * O estado é uma lista **imutável** de instantes de falha. `registrarFalha`
 * devolve sempre um array novo, já podado à janela; mutar o recebido vazaria
 * estado entre chaves diferentes no `Map` da web.
 */

/** Instantes (epoch em ms) das falhas registradas para uma chave. */
export type EstadoTentativas = readonly number[];

/** Falhas que bloqueiam (escopo §5.1). */
export const MAX_TENTATIVAS = 5;

/**
 * Teto próprio da **criação** de RNC/RAC na mesma janela (endurecimento T10.5).
 *
 * Separado do 5/15 do login de propósito: o objetivo aqui não é barrar
 * adivinhação de senha, é conter criação em massa (abertura em rajada). Por isso
 * é generoso — ~20 aberturas em 15 min não punem o caminho feliz, mas cortam o
 * abuso. É passado como `max` a `estaBloqueado`/`bloqueadoAte`; o default dessas
 * funções continua `MAX_TENTATIVAS`, então nada do login muda.
 */
export const MAX_CRIACAO = 20;

/** Janela deslizante de 15 minutos, em milissegundos (escopo §5.1). */
export const JANELA_MS = 15 * 60 * 1000;

/**
 * Falhas que ainda contam em `agora` — as demais já saíram da janela.
 *
 * A borda é estrita (`> limite`): uma falha exatamente 15 minutos velha já não
 * conta, coerente com "libera quando a janela passa".
 */
function dentroDaJanela(estado: EstadoTentativas, agora: Date): number[] {
  const limite = agora.getTime() - JANELA_MS;
  return estado.filter((instante) => instante > limite);
}

/**
 * Registra uma falha e devolve o **novo** estado, já sem as falhas vencidas.
 *
 * Podar aqui (e não só na leitura) impede que a lista cresça sem limite em uma
 * chave castigada por tentativas ao longo de horas.
 */
export function registrarFalha(estado: EstadoTentativas, agora: Date): EstadoTentativas {
  return [...dentroDaJanela(estado, agora), agora.getTime()];
}

/**
 * `true` quando há `max` ou mais falhas dentro da janela em `agora`.
 *
 * @param max Teto de falhas. Default `MAX_TENTATIVAS` (login/assinatura); a
 *   criação de RNC/RAC passa `MAX_CRIACAO`.
 */
export function estaBloqueado(
  estado: EstadoTentativas,
  agora: Date,
  max: number = MAX_TENTATIVAS,
): boolean {
  return dentroDaJanela(estado, agora).length >= max;
}

/**
 * Até quando o bloqueio dura, ou `null` se não há bloqueio.
 *
 * O prazo é contado a partir da falha **mais antiga ainda dentro da janela**:
 * assim que ela sai, a contagem cai abaixo do limite e o acesso volta. É esse
 * horário que a tela mostra ao usuário ("tente novamente às ...").
 */
export function bloqueadoAte(
  estado: EstadoTentativas,
  agora: Date,
  max: number = MAX_TENTATIVAS,
): Date | null {
  const recentes = dentroDaJanela(estado, agora);
  if (recentes.length < max) return null;

  const maisAntiga = Math.min(...recentes);
  return new Date(maisAntiga + JANELA_MS);
}

/**
 * Estado zerado — o que um login (ou assinatura) bem-sucedido devolve.
 *
 * Sucesso apaga o histórico de falhas: quem acertou a senha não deve carregar
 * um contador de erros anteriores até o fim da janela.
 */
export function limparTentativas(): EstadoTentativas {
  return [];
}
