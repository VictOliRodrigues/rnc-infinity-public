import { describe, it, expect } from 'vitest';

import { StatusRac } from '../../src/enums';
import {
  STATUS_RAC_EM_ABERTO,
  STATUS_RAC_ENCERRADOS,
  ehStatusRacEmAberto,
  ehStatusRacEncerrado,
} from '../../src/estado-rac/status';

/**
 * Testes TDD da partição de status do RAC (@rnc/core, estado-rac/status) — E12.
 *
 * **Espelho de `estado/status.ts` do RNC.** §4 do módulo diz que
 * `ENCERRADO_EFICAZ`, `ENCERRADO_INEFICAZ` e `CANCELADO` são terminais e que não
 * existe reabertura. Esta partição introduz o vocabulário "em aberto / encerrado"
 * do RAC, que sustenta a **guarda do cancelamento** ("qualquer não encerrado",
 * §9) tanto na action quanto no `where` do `updateMany` do `@rnc/db`.
 *
 * O caso que carrega o peso é o terceiro: a partição é verificada contra
 * `Object.values(StatusRac)` de verdade, não contra uma lista reescrita à mão.
 * Um status novo acrescentado ao enum sem ser classificado cai aqui, e não em
 * produção — onde ele apareceria silenciosamente do lado errado e faria a guarda
 * do cancelamento mentir.
 *
 * Valores puros: sem mock, sem I/O.
 */

describe('ehStatusRacEmAberto', () => {
  it('reconhece ABERTO, EM_TRATAMENTO e AGUARDANDO_VERIFICACAO como RAC em aberto', () => {
    const emAberto = [StatusRac.ABERTO, StatusRac.EM_TRATAMENTO, StatusRac.AGUARDANDO_VERIFICACAO];

    for (const status of emAberto) {
      expect(ehStatusRacEmAberto(status)).toBe(true);
      expect(ehStatusRacEncerrado(status)).toBe(false);
    }

    // A constante exportada precisa dizer exatamente o mesmo que o predicado:
    // é ela que vira `status: { in: [...] }` no `where` do cancelamento.
    expect(new Set(STATUS_RAC_EM_ABERTO)).toEqual(new Set(emAberto));
    expect(STATUS_RAC_EM_ABERTO).toHaveLength(emAberto.length);
  });
});

describe('ehStatusRacEncerrado', () => {
  it('reconhece os três encerramentos como terminais', () => {
    const encerrados = [
      StatusRac.ENCERRADO_EFICAZ,
      StatusRac.ENCERRADO_INEFICAZ,
      StatusRac.CANCELADO,
    ];

    for (const status of encerrados) {
      expect(ehStatusRacEncerrado(status)).toBe(true);
      expect(ehStatusRacEmAberto(status)).toBe(false);
    }

    // CANCELADO entra aqui junto com os dois encerramentos: cancelar de novo um
    // RAC já encerrado é bloqueado tanto pela guarda quanto no banco.
    expect(new Set(STATUS_RAC_ENCERRADOS)).toEqual(new Set(encerrados));
    expect(STATUS_RAC_ENCERRADOS).toHaveLength(encerrados.length);
  });
});

describe('partição de StatusRac', () => {
  it('as duas listas particionam StatusRac sem sobra nem sobreposição', () => {
    const todos = Object.values(StatusRac);
    const emAberto = [...STATUS_RAC_EM_ABERTO];
    const encerrados = [...STATUS_RAC_ENCERRADOS];
    const uniao = [...emAberto, ...encerrados];

    // União = todos os status do enum. Nenhum fica de fora das duas listas.
    expect(new Set(uniao)).toEqual(new Set(todos));

    // Mesmo comprimento prova que nada foi contado duas vezes — junto com a
    // igualdade de conjuntos acima, é a definição de partição.
    expect(uniao).toHaveLength(todos.length);
    expect(todos).toHaveLength(6);

    // Interseção vazia, dita explicitamente.
    const intersecao = emAberto.filter((status) => encerrados.includes(status));
    expect(intersecao).toEqual([]);

    // E os predicados concordam com as listas para TODO status do enum. Sem esta
    // varredura, um status novo poderia ser classificado por um `default`
    // implícito ("tudo que não conheço é encerrado") e ninguém perceberia.
    for (const status of todos) {
      expect(ehStatusRacEmAberto(status)).toBe(emAberto.includes(status));
      expect(ehStatusRacEncerrado(status)).toBe(encerrados.includes(status));
      expect(ehStatusRacEmAberto(status)).toBe(!ehStatusRacEncerrado(status));
    }
  });
});
