import { randomInt } from 'node:crypto';

import { gerarSenhaTemporaria as gerarPura, type Sorteio } from '@rnc/core';

/**
 * Borda de I/O da senha temporária (E3 · T3.2) — servidor apenas.
 *
 * O core não sorteia, do mesmo jeito que não lê o relógio: `gerarSenhaTemporaria`
 * recebe a fonte de aleatoriedade por parâmetro, e é **aqui** que ela é
 * fornecida. É a mesma divisão que `lib/assinatura.ts` faz com `new Date()`.
 *
 * A fonte é `randomInt` de `node:crypto`, **não** `Math.random`: esta senha é
 * uma credencial de acesso, ainda que de vida curta. `Math.random` não é
 * criptograficamente seguro e seria uma escolha difícil de justificar numa
 * auditoria — o custo de usar a versão correta aqui é zero.
 *
 * `randomInt(max)` devolve um inteiro em `[0, max)`, exatamente o contrato de
 * `Sorteio`, e é livre do viés de módulo que um `% max` sobre bytes teria.
 */

const sortear: Sorteio = (limite: number) => randomInt(limite);

/**
 * Uma senha temporária pronta para entregar à pessoa.
 *
 * Ela aparece **uma única vez**, no retorno da server action que a gerou.
 * Nunca é gravada em claro, nunca vai para log — só o hash Argon2id vai para o
 * banco, e `precisaTrocarSenha` vai a `true`.
 */
export function gerarSenhaTemporaria(): string {
  return gerarPura(sortear);
}
