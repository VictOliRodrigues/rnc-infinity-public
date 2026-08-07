import { describe, it, expect } from 'vitest';

import { FAIXAS_PARADO, estiloParadoHa, rotuloParadoHa } from '../lib/parado';

/**
 * Testes TDD da coluna "Parado há" na camada de UI (@rnc/web, lib/parado) —
 * E5 · T5.2, casos 49 a 55 do plano.
 *
 * Divisão de responsabilidade: o core diz **há quanto tempo** a RNC está parada
 * (`instanteParada` + `diasParados`, em `@rnc/core/estado/parado`); esta camada
 * diz **como isso aparece** — o rótulo textual e a faixa de urgência.
 *
 * Puro: número → string. Sem React, sem DOM, sem mock (env `node`).
 *
 * Duas decisões do plano que os casos ancoram:
 *
 * - **§5.2: "3 dias e 3 meses não podem parecer a mesma coisa".** Por isso o
 *   rótulo muda de unidade a partir de 30 dias, em vez de mostrar "94 dias" —
 *   número grande em coluna estreita vira ruído e o leitor para de comparar.
 * - **Decisão 4: as faixas de urgência são escolha de produto, não regra.** §12
 *   é explícito em não haver SLA na v1, então os limites moram num
 *   `FAIXAS_PARADO` exportado e nomeado — para virar parâmetro no dia em que
 *   houver prazo formal, sem caça a número mágico. O caso 55 lê os limites da
 *   constante justamente para que mudar a política não exija reescrever teste.
 *
 * `null` significa "não está parada" (ciclo encerrado — ver a tabela de
 * `instanteParada`), e não "sem informação": a coluna mostra o traço, nunca uma
 * contagem herdada de `null`.
 */

describe('rotuloParadoHa', () => {
  it('zero dia é "hoje"', () => {
    const rotulo = rotuloParadoHa(0);

    // "0 dias" na coluna de urgência lê como dado faltando; "hoje" lê como
    // "acabou de chegar".
    expect(rotulo).toBe('hoje');
  });

  it('um dia usa singular', () => {
    const rotulo = rotuloParadoHa(1);

    expect(rotulo).toBe('1 dia');
  });

  it('poucos dias aparecem em dias', () => {
    const rotulo = rotuloParadoHa(12);

    expect(rotulo).toBe('12 dias');
  });

  it('a partir de trinta dias aparece em meses', () => {
    const rotulo = rotuloParadoHa(65);

    // §5.2: a coluna existe para dar noção de urgência sem SLA. "65 dias" e
    // "2 meses" são o mesmo dado, mas só o segundo se distingue de "5 dias"
    // numa varredura visual da lista.
    expect(rotulo).toBe('2 meses');
  });

  it('trinta dias exatos usa singular de mês', () => {
    const rotulo = rotuloParadoHa(30);

    // A virada de unidade é em 30 — e no primeiro mês o texto é singular:
    // "1 meses" na tela é o tipo de erro que mina a confiança no relatório.
    expect(rotulo).toBe('1 mês');
  });

  it('RNC encerrada não mostra tempo', () => {
    const rotulo = rotuloParadoHa(null);

    // `null` vem de `instanteParada` para os três status terminais. Uma
    // conversão descuidada (`Number(null)` → 0) mostraria "hoje" em toda RNC
    // encerrada — a lista inteira pareceria recém-chegada.
    expect(rotulo).toBe('—');
  });
});

describe('estiloParadoHa', () => {
  it('as faixas vêm da constante e produzem estilos distintos', () => {
    const neutro = estiloParadoHa(0);
    const atencao = estiloParadoHa(20);
    const critico = estiloParadoHa(90);

    // Três faixas, três estilos: se dois colapsassem, a coluna perderia
    // exatamente a distinção que ela existe para dar.
    expect(new Set([neutro, atencao, critico]).size).toBe(3);
    for (const estilo of [neutro, atencao, critico]) {
      expect(typeof estilo).toBe('string');
      expect(estilo.trim().length).toBeGreaterThan(0);
    }

    // Decisão 4: o COMPORTAMENTO das faixas é lido da constante, não escrito à
    // mão. Trocar a política de produto (um SLA formal em T10.x, por exemplo)
    // não invalida as asserções de comportamento abaixo — só as duas últimas,
    // que pinam os valores da v1 de propósito.
    expect(FAIXAS_PARADO.atencao).toBeLessThan(FAIXAS_PARADO.critico);
    expect(estiloParadoHa(FAIXAS_PARADO.atencao - 1)).toBe(neutro);
    expect(estiloParadoHa(FAIXAS_PARADO.atencao)).toBe(atencao);
    expect(estiloParadoHa(FAIXAS_PARADO.critico - 1)).toBe(atencao);
    expect(estiloParadoHa(FAIXAS_PARADO.critico)).toBe(critico);

    // Os valores da decisão 4: até 7 dias neutro, 8 a 30 atenção, 31+ crítico.
    expect(FAIXAS_PARADO.atencao).toBe(8);
    expect(FAIXAS_PARADO.critico).toBe(31);

    // RNC encerrada não está parada: não pode herdar cor de urgência nenhuma.
    const encerrada = estiloParadoHa(null);
    expect(typeof encerrada).toBe('string');
    expect(encerrada).not.toBe(atencao);
    expect(encerrada).not.toBe(critico);
  });
});
