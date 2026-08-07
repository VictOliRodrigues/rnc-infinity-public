import { describe, it, expect } from 'vitest';

import {
  ErroNumeracao,
  formatarNumero,
  formatarNumeroRac,
  proximoSequencial,
} from '../../src/numeracao';

/**
 * Testes TDD da numeração das RNC (@rnc/core, src/numeracao) — E4 · T4.1.
 *
 * Escopo §7: formato `0001/2026`, sequencial reiniciando em janeiro, gerado
 * dentro da transação de criação para não haver buraco nem duplicidade. O
 * **número inicial é parâmetro** da implantação (`RNC_SEQ_INICIAL`).
 *
 * Aqui mora só a REGRA PURA. A atomicidade (transação + trava consultiva por
 * ano) é de `@rnc/db`; o filtro por ano que faz a série reiniciar em janeiro é
 * da consulta, não destas funções.
 *
 * Duas invariantes que os casos protegem:
 *
 * - **`formatarNumero` não trunca acima de 9999.** Perder um dígito produziria
 *   duas RNC com a mesma identificação no mesmo ano — exatamente o achado que
 *   aparece em auditoria.
 * - **`proximoSequencial` nunca anda para trás.** É `max(ultimo + 1, inicial)`,
 *   o que cobre o cutover real (T10.3) de ELEVAR o `RNC_SEQ_INICIAL` depois de
 *   já existirem registros do ano.
 */

describe('formatarNumero', () => {
  it('formata o número com quatro dígitos e o ano', () => {
    expect(formatarNumero(1, 2026)).toBe('0001/2026');
  });

  it('preserva todos os dígitos acima de 9999', () => {
    // Truncar para quatro dígitos faria a 10000ª RNC virar "0000/2026" ou
    // "1000/2026" — identificação duplicada dentro do mesmo ano.
    expect(formatarNumero(10000, 2026)).toBe('10000/2026');
  });

  it('formata o último número de quatro dígitos', () => {
    expect(formatarNumero(9999, 2026)).toBe('9999/2026');
  });

  it('recusa sequencial zero ou negativo', () => {
    expect(() => formatarNumero(0, 2026)).toThrow(ErroNumeracao);
    expect(() => formatarNumero(-1, 2026)).toThrow(ErroNumeracao);
  });

  it('recusa sequencial fracionário', () => {
    expect(() => formatarNumero(1.5, 2026)).toThrow(ErroNumeracao);
  });

  it('recusa ano fora de quatro dígitos', () => {
    expect(() => formatarNumero(1, 999)).toThrow(ErroNumeracao);
  });
});

describe('formatarNumeroRac', () => {
  it('monta o número do RAC com o prefixo RAC', () => {
    // Escopo do módulo RAC §6: série própria no formato `RAC 0001/2026`. O
    // prefixo evita confundir um RNC 0001/2026 com um RAC de mesmo número.
    expect(formatarNumeroRac(1, 2026)).toBe('RAC 0001/2026');
  });

  it('preserva todos os dígitos acima de 9999', () => {
    // Herdado de `formatarNumero`: truncar produziria dois RAC com a mesma
    // identificação no mesmo ano — o achado clássico de auditoria.
    expect(formatarNumeroRac(10000, 2026)).toBe('RAC 10000/2026');
  });

  it('recusa sequencial e ano inválidos', () => {
    // A validação é a mesma de `formatarNumero` — o prefixo não afrouxa nada.
    expect(() => formatarNumeroRac(0, 2026)).toThrow(ErroNumeracao);
    expect(() => formatarNumeroRac(1, 26)).toThrow(ErroNumeracao);
  });

  it('o prefixo é o único acréscimo sobre formatarNumero', () => {
    // A coerência sai do próprio `formatarNumero`, não de um literal reescrito:
    // `proximoSequencial` e a formatação são compartilhados entre as duas séries.
    const casos: Array<[number, number]> = [
      [1, 2026],
      [7, 2026],
      [250, 2027],
      [9999, 2030],
      [10000, 2026],
    ];

    for (const [seq, ano] of casos) {
      expect(formatarNumeroRac(seq, ano)).toBe(`RAC ${formatarNumero(seq, ano)}`);
    }

    // Não vacuosidade: a varredura exercitou casos distintos e o prefixo de fato
    // aparece (um `formatarNumeroRac` que devolvesse `formatarNumero` puro
    // passaria numa asserção derivada mal escrita).
    expect(formatarNumeroRac(1, 2026)).toMatch(/^RAC /);
  });
});

describe('proximoSequencial', () => {
  it('usa o inicial configurado quando o ano não tem RNC', () => {
    // `null` = nenhuma RNC no ano (janeiro, ou implantação nova).
    expect(proximoSequencial(null, 1)).toBe(1);
  });

  it('respeita um inicial diferente de 1 na virada da série', () => {
    // Cutover de T10.3: já existem RNC em papel numeradas até 249, então a série
    // digital começa em 250 para não repetir identificação.
    expect(proximoSequencial(null, 250)).toBe(250);
  });

  it('incrementa a partir do último do ano', () => {
    expect(proximoSequencial(7, 1)).toBe(8);
  });

  it('nunca anda para trás quando o inicial é elevado depois', () => {
    // `RNC_SEQ_INICIAL` alterado com registros já existentes no ano: um
    // `ultimo + 1` puro devolveria 4 e colidiria com a série de papel que a
    // implantação acabou de reservar.
    expect(proximoSequencial(3, 250)).toBe(250);
  });

  it('continua do último quando ele já passou do inicial', () => {
    // O `max` não pode congelar a série no inicial depois que ela o ultrapassou.
    expect(proximoSequencial(300, 250)).toBe(301);
  });

  it('recusa último sequencial inválido', () => {
    expect(() => proximoSequencial(0, 1)).toThrow(ErroNumeracao);
    expect(() => proximoSequencial(1.5, 1)).toThrow(ErroNumeracao);
  });

  it('recusa sequencial inicial menor que 1', () => {
    expect(() => proximoSequencial(null, 0)).toThrow(ErroNumeracao);
  });
});
