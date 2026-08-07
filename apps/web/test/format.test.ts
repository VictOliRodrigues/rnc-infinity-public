import { describe, it, expect } from 'vitest';

import {
  dataIsoEmSaoPaulo,
  fimDoDiaEmSaoPaulo,
  formatarData,
  formatarDataHora,
  inicioDoDiaEmSaoPaulo,
} from '../lib/format';

/**
 * Testes TDD dos formatadores de data pt-BR (@rnc/web, lib/format).
 *
 * `formatarData` produz `dd/mm/aaaa` e `formatarDataHora` produz
 * `dd/mm/aaaa HH:mm`, sempre no fuso `America/Sao_Paulo` (o sistema é usado no
 * Brasil e o dia civil precisa bater com o horário local, não com UTC).
 *
 * As entradas são instantes absolutos (`Date` com offset ou `Z` explícito),
 * portanto os resultados independem do relógio e do fuso do host que roda o
 * teste — o fuso é fixado dentro da função de produção via `Intl`, não aqui.
 */

describe('formatarData', () => {
  it('formata uma data no padrão dd/mm/aaaa', () => {
    const resultado = formatarData(new Date('2026-07-20T14:32:00-03:00'));

    expect(resultado).toBe('20/07/2026');
  });

  it('preenche dia e mês com zero à esquerda', () => {
    const resultado = formatarData(new Date('2026-01-05T09:00:00-03:00'));

    expect(resultado).toBe('05/01/2026');
  });

  it('usa o fuso de São Paulo para o dia civil', () => {
    // 02:00 UTC do dia 21 é 23:00 do dia 20 em São Paulo (UTC-3).
    const resultado = formatarData(new Date('2026-07-21T02:00:00Z'));

    expect(resultado).toBe('20/07/2026');
  });

  it('retorna string vazia para data inválida', () => {
    const resultado = formatarData(new Date('xxx'));

    expect(resultado).toBe('');
  });
});

describe('formatarDataHora', () => {
  it('formata data e hora no padrão dd/mm/aaaa HH:mm', () => {
    const resultado = formatarDataHora(new Date('2026-07-20T14:32:00-03:00'));

    expect(resultado).toBe('20/07/2026 14:32');
  });

  it('aplica o fuso de São Paulo na hora exibida', () => {
    // 02:00 UTC do dia 21 é 23:00 do dia 20 em São Paulo (UTC-3).
    const resultado = formatarDataHora(new Date('2026-07-21T02:00:00Z'));

    expect(resultado).toBe('20/07/2026 23:00');
  });
});

/**
 * `dataIsoEmSaoPaulo` (E4) — o "hoje" de referência do sistema.
 *
 * Data de dia inteiro trafega como string ISO `AAAA-MM-DD` (ver
 * `@rnc/core/datas`), e quem sabe o fuso é esta camada. Esta função produz a
 * data civil de São Paulo a partir de um instante absoluto: é ela que alimenta
 * o `max` do `<input type="date">` na tela E a referência que o schema Zod usa
 * no servidor, os dois com o mesmo valor.
 *
 * Formato ISO, e não `dd/mm/aaaa`, justamente porque o destino é comparação e
 * não exibição: em ISO a ordem lexicográfica é a ordem cronológica.
 */
describe('dataIsoEmSaoPaulo', () => {
  it('devolve a data civil de São Paulo em formato ISO', () => {
    const resultado = dataIsoEmSaoPaulo(new Date('2026-07-21T15:00:00Z'));

    expect(resultado).toBe('2026-07-21');
  });

  it('usa o dia de São Paulo, não o de UTC, na virada do dia', () => {
    // 02:00 UTC do dia 22 é 23:00 do dia 21 em São Paulo. Uma implementação com
    // `toISOString().slice(0, 10)` devolveria '2026-07-22' e recusaria como
    // "futura" uma RNC aberta sobre o ocorrido de hoje — a regressão que o uso
    // de string ISO existe para evitar.
    const resultado = dataIsoEmSaoPaulo(new Date('2026-07-22T02:00:00Z'));

    expect(resultado).toBe('2026-07-21');
  });

  it('devolve vazio para instante inválido', () => {
    // Mesma política dos formatadores acima: data inválida não lança, para não
    // derrubar a renderização de uma tela inteira.
    const resultado = dataIsoEmSaoPaulo(new Date('nada'));

    expect(resultado).toBe('');
  });
});

/**
 * `inicioDoDiaEmSaoPaulo` / `fimDoDiaEmSaoPaulo` (E5 · T5.2) — os limites do
 * filtro de período da lista (§5.2). Casos 56 a 59 do plano.
 *
 * O caminho inverso de `dataIsoEmSaoPaulo`: a query traz a data civil como
 * string ISO (`<input type="date">`) e o Prisma compara `DateTime` em UTC,
 * então alguém precisa converter "o dia 21 em São Paulo" no intervalo absoluto
 * `[2026-07-21T03:00Z, 2026-07-22T02:59:59.999Z]`.
 *
 * É o bug clássico do filtro de período: `new Date('2026-07-21')` produz a
 * meia-noite **de UTC**, que em São Paulo é 21:00 do dia 20 — o intervalo
 * inteiro anda 3 horas para trás e some com o que foi registrado depois das
 * 21:00, justamente o turno da noite do chão de fábrica.
 *
 * Data inválida devolve `null` (o filtro é ignorado), na mesma política de não
 * lançar dos formatadores acima: URL editada à mão não pode derrubar a lista.
 */
describe('inicioDoDiaEmSaoPaulo e fimDoDiaEmSaoPaulo', () => {
  /** Prova que o limite existe (e não é `null`) antes de comparar instantes. */
  function limite(valor: Date | null): Date {
    if (valor === null) {
      throw new Error('esperava um limite de dia válido, e veio null');
    }
    return valor;
  }

  it('início do dia é a meia-noite de São Paulo, não de UTC', () => {
    const inicio = limite(inicioDoDiaEmSaoPaulo('2026-07-21'));

    // 00:00 em São Paulo (UTC-3) é 03:00Z do mesmo dia. Uma implementação com
    // `new Date('2026-07-21')` devolveria `2026-07-21T00:00:00.000Z`.
    expect(inicio.toISOString()).toBe('2026-07-21T03:00:00.000Z');
  });

  it('fim do dia cobre um registro criado às 22h no horário local', () => {
    // RNC aberta às 22:00 de 21/07 em São Paulo — já é dia 22 em UTC.
    const dataAbertura = new Date('2026-07-21T22:00:00-03:00');
    const inicio = limite(inicioDoDiaEmSaoPaulo('2026-07-21'));
    const fim = limite(fimDoDiaEmSaoPaulo('2026-07-21'));

    // Filtrar "de 21/07 até 21/07" tem que trazer este registro. Com o teto em
    // `2026-07-21T00:00Z` (ou mesmo `T23:59` de UTC) ele ficaria de fora, e a
    // pessoa concluiria que a RNC que ela mesma abriu à noite sumiu do sistema.
    expect(dataAbertura.getTime()).toBeGreaterThanOrEqual(inicio.getTime());
    expect(dataAbertura.getTime()).toBeLessThanOrEqual(fim.getTime());

    // E o teto é o ÚLTIMO milissegundo do dia civil, ancorado no instante
    // absoluto como o piso do caso anterior. Sem esta linha, este caso e o
    // seguinte só cercam o teto entre 01:00Z e 03:30Z: um `fim` errado por uma
    // hora (23:00 local) passaria nos dois e continuaria comendo o fim do turno
    // da noite — e nenhum outro teste do repositório fixa este limite.
    expect(fim.toISOString()).toBe('2026-07-22T02:59:59.999Z');
  });

  it('o dia seguinte não entra no intervalo', () => {
    // 00:30 de 22/07 em São Paulo: o outro lado do mesmo erro — um teto
    // generoso demais (somar 24h ao dia UTC) arrastaria a madrugada seguinte
    // para dentro do filtro.
    const dataAbertura = new Date('2026-07-22T00:30:00-03:00');
    const fim = limite(fimDoDiaEmSaoPaulo('2026-07-21'));

    expect(dataAbertura.getTime()).toBeGreaterThan(fim.getTime());
  });

  it('data inválida não produz limite', () => {
    // 31 de fevereiro: aparece de URL editada à mão ou de um marcador colado.
    expect(() => inicioDoDiaEmSaoPaulo('2026-02-31')).not.toThrow();
    expect(() => fimDoDiaEmSaoPaulo('2026-02-31')).not.toThrow();

    // `null` é o sinal de "sem limite" que `whereFiltro` usa para simplesmente
    // ignorar o período (ver `filtros-rnc.test.ts`, caso 67). Devolver uma
    // `Invalid Date` faria o Prisma estourar no meio da consulta da lista.
    expect(inicioDoDiaEmSaoPaulo('2026-02-31')).toBeNull();
    expect(fimDoDiaEmSaoPaulo('2026-02-31')).toBeNull();
  });
});
