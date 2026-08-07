/**
 * Parser puro do parâmetro de ambiente do sequencial inicial da numeração
 * (@rnc/db).
 *
 * Serve às DUAS séries: `RNC_SEQ_INICIAL` (§7 do RNC) e — desde E11 · T11.1 —
 * `RAC_SEQ_INICIAL` (§6 do RAC). O contrato numérico é idêntico; `nomeVar` só
 * troca o **nome da variável na mensagem de erro**, para o operador de
 * implantação ser mandado ao lugar certo do `.env`. O valor é decidido na
 * IMPLANTAÇÃO: continuar a série do papel emitida em 2026 ou virar a série
 * digital em 2027.
 *
 * Contrato (fixado por `test/seq-inicial.test.ts`):
 *  - inteiro >= 1 informado                        -> devolve o número;
 *  - ausente (`undefined`) ou vazio (`''`/espaços) -> assume 1 (default);
 *  - zero, negativo, fracionário ou não numérico   -> lança `Error` citando `nomeVar`.
 *
 * Por que falhar rápido no boot em vez de tolerar um valor esquisito?
 * Semear numeração inválida (0, negativa ou fracionária) corromperia a série
 * de identificação — um dado imutável, difícil de reverter depois de gerado.
 * Abortar o bootstrap com uma mensagem clara é preferível a deixar o sistema
 * subir com um ponto de partida errado.
 *
 * Função pura: sem I/O, sem banco. Só entra e sai valor — daí ser um seam
 * testável do bootstrap, separado do seed que faz I/O.
 *
 * @param nomeVar Nome da variável de ambiente, só para a mensagem de erro
 *   (default `RNC_SEQ_INICIAL`, para preservar o comportamento do RNC).
 */
export function lerSeqInicial(
  raw: string | undefined,
  nomeVar = 'RNC_SEQ_INICIAL',
): number {
  // Ausente ou só espaços em branco -> default 1.
  const valor = raw?.trim() ?? '';
  if (valor === '') {
    return 1;
  }

  // Aceita SOMENTE dígitos. A checagem é na string (não no número) de
  // propósito: `Number('1.5')` seria 1.5 e `Number('0x1')`/notação científica
  // também escapariam de uma validação frouxa. O regex barra sinal, ponto ou
  // vírgula decimal, espaços internos e qualquer texto — sobra apenas inteiro.
  if (!/^\d+$/.test(valor)) {
    throw new Error(
      `${nomeVar} inválido: "${raw}". Informe um inteiro >= 1 ` +
        `(ex.: "1"), ou deixe em branco para assumir 1.`,
    );
  }

  const numero = Number(valor);
  // Rede de segurança: rejeita o zero (regex deixa passar "0") e reforça a
  // garantia de inteiro >= 1.
  if (!Number.isInteger(numero) || numero < 1) {
    throw new Error(
      `${nomeVar} inválido: "${raw}". O sequencial inicial deve ser ` +
        `um inteiro >= 1.`,
    );
  }

  return numero;
}
