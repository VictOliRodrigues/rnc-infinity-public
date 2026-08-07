/**
 * Credencial — hash e verificação de senha com Argon2id (escopo §8).
 *
 * Fica na camada web de propósito: `@rnc/core` é TypeScript puro, sem I/O e sem
 * binding nativo. O algoritmo é o mesmo usado pelo seed de `@rnc/db`
 * (`@node-rs/argon2`, cujo default é Argon2id), então o hash gravado na carga
 * inicial é verificável aqui sem nenhuma conversão.
 *
 * Este módulo é o ÚNICO lugar que toca `senhaHash`. Nada aqui devolve o hash
 * nem o registra em log.
 */

import { hash, verify } from '@node-rs/argon2';

/**
 * Gera o hash Argon2id de uma senha em texto puro.
 *
 * Usa os parâmetros default do `@node-rs/argon2` (Argon2id, custo calibrado
 * pela biblioteca) — mexer nisso sem medir só piora.
 */
export async function gerarHash(senha: string): Promise<string> {
  return hash(senha);
}

/**
 * `true` se a senha corresponde ao hash armazenado.
 *
 * A ordem dos argumentos é a do `@node-rs/argon2`: **hash primeiro**, senha
 * depois. Inverter é o erro clássico do pacote e rejeitaria toda senha correta.
 *
 * Hash corrompido ou em formato desconhecido devolve `false` em vez de lançar:
 * uma linha estragada no banco tem que virar "senha inválida" para aquele
 * usuário, não erro 500 na tela de login de todo mundo.
 */
export async function verificarSenha(
  hashArmazenado: string,
  senha: string,
): Promise<boolean> {
  try {
    return await verify(hashArmazenado, senha);
  } catch {
    return false;
  }
}
