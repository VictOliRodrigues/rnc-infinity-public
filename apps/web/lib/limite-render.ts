/**
 * Semáforo de concorrência de render de PDF (Fase C — DoS por exportação).
 *
 * `@react-pdf/renderer` renderiza **no servidor** e é caro (carrega o Yoga em
 * WASM, monta a árvore, serializa o PDF). Sem teto de concorrência, um punhado de
 * exportações simultâneas — fáceis de disparar, é só um `GET` autenticado —
 * consome CPU e memória e derruba o processo único do contêiner.
 *
 * O semáforo concede até {@link MAX_RENDERS_SIMULTANEOS} vagas ao mesmo tempo;
 * além disso, `adquirirVagaRender()` devolve `false` e a rota responde 429/503
 * ("tente de novo já"), em vez de aceitar a carga e cair. Concluir o render
 * **libera a vaga** (`liberarVagaRender()`), sempre num `finally` na rota — vaga
 * que vaza por erro no meio do render nunca volta, e o teto encolhe até zerar.
 *
 * Estado em memória do processo, como o `Map` do `lib/rate-limit`: é um contêiner
 * só. Mais de uma réplica exigiria coordenar isto (semáforo distribuído), mas a
 * topologia atual (compose/Coolify, 1 réplica) não tem esse problema —
 * troca-se ESTE arquivo se um dia tiver.
 */

/**
 * Renders de PDF simultâneos permitidos.
 *
 * Baixo de propósito: o objetivo é limitar o pico de CPU/memória, não maximizar
 * vazão. Com o semáforo, o número de renders concorrentes é limitado
 * independentemente de quantas requisições cheguem de uma vez.
 */
export const MAX_RENDERS_SIMULTANEOS = 3;

let emUso = 0;

/**
 * Tenta ocupar uma vaga de render.
 *
 * `true` se conseguiu (há vaga), `false` se o teto está cheio — nesse caso a rota
 * responde 429/503 sem renderizar. Quem recebe `true` **precisa** liberar a vaga
 * depois (`liberarVagaRender`), num `finally`.
 */
export function adquirirVagaRender(): boolean {
  if (emUso >= MAX_RENDERS_SIMULTANEOS) return false;
  emUso += 1;
  return true;
}

/**
 * Devolve uma vaga ao concluir (ou falhar) um render.
 *
 * Nunca deixa o contador abaixo de zero: uma liberação a mais (defensiva) não
 * pode "criar" vagas fantasmas que furariam o teto.
 */
export function liberarVagaRender(): void {
  if (emUso > 0) emUso -= 1;
}

/**
 * Zera o semáforo.
 *
 * Existe para os testes (o contador é de módulo e sobrevive entre casos), como o
 * `limparTudo()` do rate-limit.
 */
export function limparRenders(): void {
  emUso = 0;
}
