/**
 * Numeração das RNC (escopo §7) — E4 · T4.1.
 *
 * Formato `0001/2026`, sequencial **reiniciando em janeiro**. Aqui mora só a
 * regra pura; quem garante atomicidade é `@rnc/db`, gerando o número dentro da
 * transação de criação e serializando-a com uma trava consultiva por ano. O
 * reinício em janeiro vem do **filtro por ano da consulta**, não destas funções:
 * elas nunca veem mais de um ano por vez.
 *
 * O número é a identificação do documento no sistema da qualidade — imutável
 * depois de gerado e usado em auditoria. Por isso toda entrada inválida lança em
 * vez de assumir um valor: um número errado é muito mais caro de reverter do que
 * um envio recusado.
 */

/** Erro de numeração — entrada que produziria um número inválido. */
export class ErroNumeracao extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroNumeracao';
  }
}

/** Dígitos do sequencial no número formatado (`0001/2026`). */
export const LARGURA_SEQUENCIAL = 4;

/** Sequencial precisa ser inteiro >= 1 — zero e fração não identificam nada. */
function garantirSequencial(valor: number, rotulo: string): void {
  if (!Number.isInteger(valor) || valor < 1) {
    throw new ErroNumeracao(`${rotulo} inválido: ${valor}. Informe um inteiro >= 1.`);
  }
}

/**
 * Monta o número do RNC: `formatarNumero(1, 2026)` → `'0001/2026'`.
 *
 * **Não trunca acima de 9999** — `formatarNumero(10000, 2026)` é `'10000/2026'`,
 * e não `'0000/2026'`. Perder um dígito produziria duas RNC com a mesma
 * identificação dentro do mesmo ano, que é exatamente o tipo de achado que
 * aparece em auditoria. O `padStart` só completa; nunca corta.
 *
 * @throws `ErroNumeracao` com sequencial < 1, fracionário, ou ano fora de 4 dígitos.
 */
export function formatarNumero(sequencial: number, ano: number): string {
  garantirSequencial(sequencial, 'Sequencial');

  if (!Number.isInteger(ano) || ano < 1000 || ano > 9999) {
    throw new ErroNumeracao(`Ano inválido: ${ano}. Informe um ano de quatro dígitos.`);
  }

  return `${String(sequencial).padStart(LARGURA_SEQUENCIAL, '0')}/${ano}`;
}

/** Prefixo da série do RAC (escopo do módulo RAC §6). */
export const PREFIXO_RAC = 'RAC ';

/**
 * Monta o número do RAC: `formatarNumeroRac(1, 2026)` → `'RAC 0001/2026'`.
 *
 * Série **própria e independente** do RNC (escopo do módulo RAC §6). O prefixo
 * `RAC ` é o **único** acréscimo sobre `formatarNumero`: evita confundir um
 * `RNC 0001/2026` com um `RAC` de mesmo número. Toda a disciplina — `padStart`,
 * o não-truncamento acima de 9999 e a validação de sequencial/ano — vem de
 * `formatarNumero`, sem cópia. `proximoSequencial` é genérico e serve às duas
 * séries; a atomicidade da série do RAC é de `@rnc/db` (`criarRac`), com uma
 * chave de trava distinta (`4712`) da do RNC (`4711`).
 *
 * @throws `ErroNumeracao` com sequencial < 1, fracionário, ou ano fora de 4 dígitos.
 */
export function formatarNumeroRac(sequencial: number, ano: number): string {
  return `${PREFIXO_RAC}${formatarNumero(sequencial, ano)}`;
}

/**
 * Próximo sequencial do ano: `max(ultimo + 1, inicial)`.
 *
 * - **Sem RNC no ano** (`ultimoSequencial === null`) → o inicial configurado.
 *   É o caso de janeiro e o da implantação nova.
 * - **Com RNC no ano** → o seguinte, mas nunca abaixo do inicial.
 *
 * O `max` cobre o cutover real de T10.3: elevar o `RNC_SEQ_INICIAL` **depois**
 * de já existirem registros do ano (a implantação descobre que havia RNC em
 * papel até a 249 e reserva a série). Com um `ultimo + 1` puro, a numeração
 * voltaria a colidir com o papel. A série nunca anda para trás nem repete.
 *
 * @param ultimoSequencial Maior sequencial já gravado NO ANO, ou `null`.
 * @param sequencialInicial Ponto de partida da série (`RNC_SEQ_INICIAL`).
 * @throws `ErroNumeracao` com qualquer um dos dois fora de inteiro >= 1.
 */
export function proximoSequencial(
  ultimoSequencial: number | null | undefined,
  sequencialInicial: number,
): number {
  garantirSequencial(sequencialInicial, 'Sequencial inicial');

  if (ultimoSequencial === null || ultimoSequencial === undefined) {
    return sequencialInicial;
  }

  garantirSequencial(ultimoSequencial, 'Último sequencial');

  return Math.max(ultimoSequencial + 1, sequencialInicial);
}
