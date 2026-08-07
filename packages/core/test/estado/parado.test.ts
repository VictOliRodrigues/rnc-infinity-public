import { describe, it, expect } from 'vitest';

import { StatusRnc } from '../../src/enums';
import { ehStatusEncerrado } from '../../src/estado/status';
import { diasParados, instanteParada, type MarcosRnc } from '../../src/estado/parado';

/**
 * Testes TDD da derivação "Parado há" (@rnc/core, src/estado/parado) — E5 · T5.2.
 *
 * Escopo §5.2: a coluna "Parado há" é **calculada dos carimbos**
 * (`dataAbertura`, `designadoEm`, `assinadoResponsavelEm`), não é campo novo. É
 * ela que dá a noção de urgência da lista, porque a v1 não tem prazo formal
 * (§12) — o sistema não sabe o que é "atrasado", só há quanto tempo ninguém
 * mexe.
 *
 * `instanteParada` responde "desde quando", por status:
 *
 *   ABERTA                  → dataAbertura            (esperando designação)
 *   EM_TRATATIVA            → designadoEm             (esperando o responsável)
 *   AGUARDANDO_VERIFICACAO  → assinadoResponsavelEm   (esperando o RGQ)
 *   encerrados (3)          → null                    (não está parada)
 *
 * **Os fallbacks existem por causa do schema.** `designadoEm` e
 * `assinadoResponsavelEm` são anuláveis: uma linha inconsistente (importação,
 * cutover, bug antigo) não pode derrubar a tela nem mostrar "parado há 56 anos"
 * pela conversão de `null` para a época Unix. O tempo exibido cai para o
 * carimbo anterior — conservador e sempre existente, porque `dataAbertura` não
 * é anulável.
 *
 * `diasParados` conta **períodos completos de 24h**, nunca negativo. Não conta
 * dia civil de propósito: isso exigiria fuso, e o core não conhece fuso (mesma
 * razão de `datas.ts` tratar data civil como string).
 *
 * Funções puras: o "agora" é sempre injetado como parâmetro — nada aqui lê o
 * relógio.
 */

const ABERTURA = new Date('2026-07-01T13:00:00.000Z');
const DESIGNACAO = new Date('2026-07-05T13:00:00.000Z');
const ASSINATURA_RESPONSAVEL = new Date('2026-07-10T13:00:00.000Z');

/** Marcos completos; cada caso sobrescreve o que quer testar. */
function marcos(alteracoes: Partial<MarcosRnc> = {}): MarcosRnc {
  return {
    status: StatusRnc.ABERTA,
    dataAbertura: ABERTURA,
    designadoEm: null,
    assinadoResponsavelEm: null,
    ...alteracoes,
  };
}

describe('instanteParada — carimbo de referência por status', () => {
  it('RNC aberta está parada desde a abertura', () => {
    const desde = instanteParada(marcos({ status: StatusRnc.ABERTA }));

    expect(desde).toEqual(ABERTURA);
  });

  it('RNC em tratativa está parada desde a designação', () => {
    // A espera passou a ser do responsável designado: contar da abertura
    // culparia a fila da qualidade por um tempo que já não é dela.
    const desde = instanteParada(
      marcos({ status: StatusRnc.EM_TRATATIVA, designadoEm: DESIGNACAO }),
    );

    expect(desde).toEqual(DESIGNACAO);
    expect(desde).not.toEqual(ABERTURA);
  });

  it('RNC aguardando verificação está parada desde a assinatura do responsável', () => {
    const desde = instanteParada(
      marcos({
        status: StatusRnc.AGUARDANDO_VERIFICACAO,
        designadoEm: DESIGNACAO,
        assinadoResponsavelEm: ASSINATURA_RESPONSAVEL,
      }),
    );

    expect(desde).toEqual(ASSINATURA_RESPONSAVEL);
  });
});

describe('instanteParada — RNC encerrada', () => {
  it('RNC encerrada como eficaz não está parada', () => {
    const desde = instanteParada(
      marcos({
        status: StatusRnc.ENCERRADA_EFICAZ,
        designadoEm: DESIGNACAO,
        assinadoResponsavelEm: ASSINATURA_RESPONSAVEL,
      }),
    );

    // `null` = "não está parada", e não "não sei desde quando": o ciclo
    // terminou e a coluna mostra um traço, não um contador que cresce para
    // sempre.
    expect(desde).toBeNull();
  });

  it('RNC encerrada como ineficaz não está parada', () => {
    const desde = instanteParada(
      marcos({
        status: StatusRnc.ENCERRADA_INEFICAZ,
        designadoEm: DESIGNACAO,
        assinadoResponsavelEm: ASSINATURA_RESPONSAVEL,
      }),
    );

    expect(desde).toBeNull();
  });

  it('RNC cancelada não está parada', () => {
    const desde = instanteParada(
      marcos({ status: StatusRnc.CANCELADA, designadoEm: DESIGNACAO }),
    );

    expect(desde).toBeNull();
  });
});

describe('instanteParada — dado inconsistente', () => {
  it('tratativa sem carimbo de designação cai para a data de abertura', () => {
    // O status diz EM_TRATATIVA mas o carimbo não existe. Devolver `null` faria
    // a coluna sumir; devolver `new Date(null)` mostraria 1970. O fallback é a
    // abertura: sempre presente e conservador (nunca subestima a espera).
    const desde = instanteParada(
      marcos({ status: StatusRnc.EM_TRATATIVA, designadoEm: null }),
    );

    expect(desde).toEqual(ABERTURA);
  });

  it('verificação sem assinatura do responsável cai para a designação', () => {
    const desde = instanteParada(
      marcos({
        status: StatusRnc.AGUARDANDO_VERIFICACAO,
        designadoEm: DESIGNACAO,
        assinadoResponsavelEm: null,
      }),
    );

    expect(desde).toEqual(DESIGNACAO);
  });

  it('todo status do enum tem classificação', () => {
    // Varredura sobre o enum de verdade, não sobre uma lista reescrita à mão:
    // é o que faz um status novo aparecer aqui em vez de cair silenciosamente
    // do lado errado. O esperado é derivado da partição de `estado/status.ts`.
    const todos = Object.values(StatusRnc);
    const nulos: StatusRnc[] = [];

    for (const status of todos) {
      const entrada = marcos({
        status,
        designadoEm: DESIGNACAO,
        assinadoResponsavelEm: ASSINATURA_RESPONSAVEL,
      });

      expect(() => instanteParada(entrada)).not.toThrow();

      const desde = instanteParada(entrada);
      expect(desde).not.toBeUndefined();

      if (desde === null) {
        nulos.push(status);
      } else {
        expect(desde).toBeInstanceOf(Date);
        expect(Number.isNaN(desde.getTime())).toBe(false);
      }

      // Status encerrado não está parado; status em aberto está.
      expect(desde === null).toBe(ehStatusEncerrado(status));
    }

    // Os dois lados foram exercitados, em número fixado — senão "nenhum devolve
    // undefined" seria verdade também para uma função que devolvesse sempre
    // `null`, ou para uma varredura sobre um enum que encolheu.
    expect(todos).toHaveLength(6);
    expect(nulos).toHaveLength(3);
  });
});

describe('diasParados', () => {
  it('dias parados conta períodos completos de 24 horas', () => {
    const desde = new Date('2026-07-01T10:00:00.000Z');

    // 71 horas: o terceiro período de 24h não fechou por 1 hora.
    expect(diasParados(desde, new Date('2026-07-04T09:00:00.000Z'))).toBe(2);
    // Exatamente 72 horas: fecha o terceiro.
    expect(diasParados(desde, new Date('2026-07-04T10:00:00.000Z'))).toBe(3);
  });

  it('mesmo dia devolve zero', () => {
    const desde = new Date('2026-07-01T10:00:00.000Z');
    const agora = new Date('2026-07-01T12:00:00.000Z');

    expect(diasParados(desde, agora)).toBe(0);
  });

  it('agora anterior a desde devolve zero, não negativo', () => {
    // Relógio do servidor errado ou carimbo no futuro. "Parado há -1 dia" não
    // significa nada na tela, e um número negativo ainda passaria pela faixa de
    // urgência como se fosse recente.
    const desde = new Date('2026-07-05T10:00:00.000Z');
    const agora = new Date('2026-07-04T10:00:00.000Z');

    expect(diasParados(desde, agora)).toBe(0);
  });
});
