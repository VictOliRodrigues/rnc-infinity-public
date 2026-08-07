import { describe, it, expect } from 'vitest';

import { lerSeqInicial } from '../src/seq-inicial';

/**
 * Testes TDD do parser puro do parâmetro `RNC_SEQ_INICIAL` (@rnc/db).
 *
 * `lerSeqInicial(raw)` traduz o valor cru da variável de ambiente para o
 * sequencial inicial da numeração usado no bootstrap. O contrato:
 *  - inteiro >= 1 informado -> devolve o número;
 *  - ausente (`undefined`) ou vazio (`''`) -> assume 1 (default);
 *  - zero, negativo, fracionário ou não numérico -> lança erro (falha rápida
 *    no boot em vez de semear numeração inválida).
 *
 * É função pura: sem mock, sem I/O, sem banco. Só entra e sai valor.
 */

describe('lerSeqInicial', () => {
  it('lê um sequencial inicial válido', () => {
    const um = lerSeqInicial('1');
    const duzentosECinquenta = lerSeqInicial('250');

    expect(um).toBe(1);
    expect(duzentosECinquenta).toBe(250);
  });

  it('assume 1 quando o parâmetro não é informado', () => {
    const semValor = lerSeqInicial(undefined);
    const vazio = lerSeqInicial('');

    expect(semValor).toBe(1);
    expect(vazio).toBe(1);
  });

  it('rejeita zero e números negativos', () => {
    expect(() => lerSeqInicial('0')).toThrow();
    expect(() => lerSeqInicial('-3')).toThrow();
  });

  it('rejeita valores não inteiros ou não numéricos', () => {
    expect(() => lerSeqInicial('1.5')).toThrow();
    expect(() => lerSeqInicial('abc')).toThrow();
  });

  /**
   * Nome da variável na mensagem de erro (E11 · T11.1).
   *
   * O parser passa a servir às DUAS séries — `RNC_SEQ_INICIAL` e
   * `RAC_SEQ_INICIAL` — sem duplicar a validação. O `nomeVar` só troca o texto do
   * erro; o contrato numérico é idêntico. Uma mensagem que citasse a variável
   * errada mandaria o operador de implantação corrigir o `.env` no lugar errado.
   */
  it('cita o nome de variável informado na mensagem de erro', () => {
    // Ancorado na mensagem, não só em `toThrow`: é a mensagem que orienta o
    // cutover, e ela precisa nomear a variável certa.
    expect(() => lerSeqInicial('abc', 'RAC_SEQ_INICIAL')).toThrow(/RAC_SEQ_INICIAL/);
    expect(() => lerSeqInicial('0', 'RAC_SEQ_INICIAL')).toThrow(/RAC_SEQ_INICIAL/);
  });

  it('mantém RNC_SEQ_INICIAL como nome padrão quando nenhum é informado', () => {
    // O default preserva o comportamento do RNC: quem não passa `nomeVar`
    // continua vendo `RNC_SEQ_INICIAL` na mensagem (regressão da parametrização).
    expect(() => lerSeqInicial('abc')).toThrow(/RNC_SEQ_INICIAL/);
  });
});
