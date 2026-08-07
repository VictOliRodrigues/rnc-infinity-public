/**
 * Constantes da autenticação que NÃO podem morar em `autenticacao.ts`.
 *
 * `autenticacao.ts` é um módulo `'use server'`, e o Next 15 só permite exportar
 * funções async de um arquivo desses (toda export vira um endpoint RPC). Um
 * `export const` ali quebra o build com "Only async functions are allowed to be
 * exported in a 'use server' file". Este arquivo, sem a diretiva, é o lugar da
 * constante — importada tanto pela action quanto pelo teste.
 */

/**
 * Hash Argon2id FIXO, verificado quando o usuário não existe.
 *
 * Precisa ser um hash **válido** (parâmetros default do `@node-rs/argon2`:
 * `m=19456,t=2,p=1`), não uma string qualquer: `verify` de um hash real roda o
 * custo completo e devolve `false`, ao passo que um formato inválido lançaria na
 * hora — rápido — e reabriria justamente o vazamento de tempo que este dummy
 * fecha. Não é o hash de nenhuma conta real; a senha em claro dele não existe.
 */
export const HASH_DUMMY =
  '$argon2id$v=19$m=19456,t=2,p=1$fXqVKkSE6oVwOArFqBd5Fw$7CJM7eTZskuHJQI3LlFWtffYh19gtKPZrBUpfa88B4M';
