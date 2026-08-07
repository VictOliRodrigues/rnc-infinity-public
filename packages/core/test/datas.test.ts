import { describe, it, expect } from 'vitest';

import { ErroData, anoDeDataIso, dataIsoParaData, ehDataIso } from '../src/datas';

/**
 * Testes TDD da data civil (@rnc/core, src/datas) — E4 · T4.3.
 *
 * Data de dia inteiro (`dataOcorrido` na abertura; `dataResolucao` e
 * `dataReinspecao` em E6/E7) trafega como **string ISO `AAAA-MM-DD`**, nunca
 * como `Date`. O motivo é concreto: `<input type="date">` devolve `'2026-07-21'`
 * e `new Date('2026-07-21')` é meia-noite **UTC**, que em São Paulo é 21:00 do
 * dia **20** — o registro nasceria com um dia a menos e a regra "não futura"
 * erraria em toda fronteira do dia.
 *
 * Com string, a comparação de datas é lexicográfica (= cronológica) e não
 * depende de fuso nenhum. A conversão para `Date` só acontece na gravação, e
 * ancora o instante ao **meio-dia UTC**: é a única hora que renderiza o mesmo
 * dia civil em qualquer fuso do Brasil, com folga de ±11h para host mal
 * configurado. Meia-noite local seria a escolha frágil.
 *
 * Funções puras: não leem relógio e não formatam data (as duas proibições do
 * core). Quem produz o "hoje" de referência é `apps/web/lib/format.ts`.
 */

describe('ehDataIso', () => {
  it('aceita uma data ISO válida', () => {
    expect(ehDataIso('2026-07-21')).toBe(true);
  });

  it('recusa dia que não existe no mês', () => {
    // O regex sozinho aceitaria `2026-02-31`: a validação precisa conferir o
    // CALENDÁRIO, não só o formato. Sem isso, um dia inexistente chegaria ao
    // banco como a data que o `Date` "corrigiu" sozinho (2 de março).
    expect(ehDataIso('2026-02-31')).toBe(false);
  });

  it('aceita 29 de fevereiro em ano bissexto', () => {
    expect(ehDataIso('2024-02-29')).toBe(true);
  });

  it('recusa 29 de fevereiro em ano comum', () => {
    // 2026 não é bissexto. Um validador que só olhasse "mês 02 → até 29"
    // passaria aqui e deixaria a data errada entrar.
    expect(ehDataIso('2026-02-29')).toBe(false);
  });

  it('recusa formato fora de AAAA-MM-DD', () => {
    // Formato brasileiro digitado à mão, mês/dia sem zero à esquerda e vazio:
    // os três são recusados, senão a comparação lexicográfica com o `hojeIso`
    // deixaria de ser cronológica.
    expect(ehDataIso('21/07/2026')).toBe(false);
    expect(ehDataIso('2026-7-21')).toBe(false);
    expect(ehDataIso('')).toBe(false);
  });
});

describe('dataIsoParaData', () => {
  it('converte a data ISO ancorando ao meio-dia UTC', () => {
    const resultado = dataIsoParaData('2026-07-21');

    expect(resultado.toISOString()).toBe('2026-07-21T12:00:00.000Z');
  });

  it('a data convertida representa o mesmo dia civil em São Paulo', () => {
    // Esta é a regressão do bug de fuso, no pior caso possível: 1º de janeiro.
    // Com âncora à meia-noite UTC o resultado seria 31/12/2025 em São Paulo —
    // dia, mês E ano errados, e o RNC entraria na série do ano anterior.
    const formatador = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

    expect(formatador.format(dataIsoParaData('2026-01-01'))).toBe('01/01/2026');
  });

  it('recusa converter data inválida', () => {
    // Ancorar o TIPO do erro: um `toThrow()` solto seria satisfeito por um
    // `TypeError` de implementação quebrada.
    expect(() => dataIsoParaData('2026-02-31')).toThrow(ErroData);
  });
});

describe('anoDeDataIso', () => {
  it('extrai o ano da data ISO', () => {
    expect(anoDeDataIso('2026-07-21')).toBe(2026);
  });

  it('recusa extrair ano de valor inválido', () => {
    expect(() => anoDeDataIso('abc')).toThrow(ErroData);
  });
});
