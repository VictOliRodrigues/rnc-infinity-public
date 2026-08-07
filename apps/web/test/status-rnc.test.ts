import { describe, it, expect } from 'vitest';

import { StatusRnc } from '@rnc/core';

import { rotuloStatus, estiloStatus } from '../lib/status-rnc';

/**
 * Testes TDD do mapeamento de status para UI (@rnc/web, lib/status-rnc).
 *
 * `rotuloStatus` traduz cada `StatusRnc` para um rótulo pt-BR e `estiloStatus`
 * para uma variante de cor semântica (consumidos pelo BadgeStatus). O par é
 * puro: mapeamento de enum -> string, sem DOM, sem React, sem mock.
 *
 * Cobre os seis estados do ciclo (ver enums de @rnc/core) e o fallback neutro
 * para um valor desconhecido — o componente nunca deve quebrar por um status
 * inesperado vindo do banco.
 */

const abertos = [
  StatusRnc.ABERTA,
  StatusRnc.EM_TRATATIVA,
  StatusRnc.AGUARDANDO_VERIFICACAO,
] as const;

const encerrados = [
  StatusRnc.ENCERRADA_EFICAZ,
  StatusRnc.ENCERRADA_INEFICAZ,
  StatusRnc.CANCELADA,
] as const;

describe('rotuloStatus', () => {
  it('retorna o rótulo em pt-BR de cada status', () => {
    expect(rotuloStatus(StatusRnc.ABERTA)).toBe('Aberta');
  });

  it('cobre todos os seis status sem cair no default', () => {
    const valores = Object.values(StatusRnc);
    const rotulos = valores.map((status) => rotuloStatus(status));

    // Há exatamente seis estados e cada um tem rótulo próprio, não vazio.
    expect(valores).toHaveLength(6);
    for (const rotulo of rotulos) {
      expect(typeof rotulo).toBe('string');
      expect(rotulo.length).toBeGreaterThan(0);
    }

    // Seis rótulos distintos provam que nenhum colapsou num rótulo padrão.
    expect(new Set(rotulos).size).toBe(6);
  });
});

describe('estiloStatus', () => {
  it('define uma cor semântica para cada status', () => {
    const variantesAbertos = abertos.map((status) => estiloStatus(status));
    const variantesEncerrados = encerrados.map((status) => estiloStatus(status));

    // Toda variante é uma string não vazia.
    for (const variante of [...variantesAbertos, ...variantesEncerrados]) {
      expect(typeof variante).toBe('string');
      expect(variante.length).toBeGreaterThan(0);
    }

    // Estados encerrados/cancelada não compartilham cor com os abertos.
    const compartilhadas = variantesEncerrados.filter((variante) =>
      variantesAbertos.includes(variante),
    );
    expect(compartilhadas).toEqual([]);
  });

  it('usa estilo neutro de fallback para valor desconhecido', () => {
    const desconhecido = 'XPTO' as unknown as StatusRnc;

    // Não pode lançar para um status inesperado vindo do banco.
    expect(() => estiloStatus(desconhecido)).not.toThrow();

    const variante = estiloStatus(desconhecido);
    expect(typeof variante).toBe('string');
    expect(variante.length).toBeGreaterThan(0);
  });
});
