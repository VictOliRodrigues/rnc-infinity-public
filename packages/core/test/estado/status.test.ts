import { describe, it, expect } from 'vitest';

import { StatusRnc } from '../../src/enums';
import {
  STATUS_EM_ABERTO,
  STATUS_ENCERRADOS,
  ehStatusEmAberto,
  ehStatusEncerrado,
} from '../../src/estado/status';

/**
 * Testes TDD da partição de status (@rnc/core, estado/status).
 *
 * O escopo §3 diz que EFICAZ, INEFICAZ e CANCELADA são terminais e que não
 * existe reabertura — mas até E3 nada no domínio sabia disso. Este módulo
 * introduz o vocabulário "em aberto / encerrado" que o aviso de inativação de
 * setor (§5.10) consome hoje e que a `transicao()` de T7.4 vai reusar.
 *
 * O caso que carrega o peso é o terceiro: a partição é verificada contra
 * `Object.values(StatusRnc)` de verdade, não contra uma lista reescrita à mão.
 * Um status novo acrescentado ao enum sem ser classificado cai aqui, e não em
 * produção — onde ele apareceria silenciosamente do lado errado e faria a
 * contagem de "RNC em aberto" mentir.
 *
 * Valores puros: sem mock, sem I/O.
 */

describe('ehStatusEmAberto', () => {
  it('reconhece ABERTA, EM_TRATATIVA e AGUARDANDO_VERIFICACAO como RNC em aberto', () => {
    const emAberto = [
      StatusRnc.ABERTA,
      StatusRnc.EM_TRATATIVA,
      StatusRnc.AGUARDANDO_VERIFICACAO,
    ];

    for (const status of emAberto) {
      expect(ehStatusEmAberto(status)).toBe(true);
      expect(ehStatusEncerrado(status)).toBe(false);
    }

    // A constante exportada precisa dizer exatamente o mesmo que o predicado:
    // é ela que vai virar `status: { in: ... }` no `where` do Prisma.
    expect(new Set(STATUS_EM_ABERTO)).toEqual(new Set(emAberto));
    expect(STATUS_EM_ABERTO).toHaveLength(emAberto.length);
  });
});

describe('ehStatusEncerrado', () => {
  it('reconhece os três encerramentos como terminais', () => {
    const encerrados = [
      StatusRnc.ENCERRADA_EFICAZ,
      StatusRnc.ENCERRADA_INEFICAZ,
      StatusRnc.CANCELADA,
    ];

    for (const status of encerrados) {
      expect(ehStatusEncerrado(status)).toBe(true);
      expect(ehStatusEmAberto(status)).toBe(false);
    }

    // CANCELADA entra aqui junto com os dois encerramentos: para o aviso de
    // setor, RNC cancelada não é trabalho pendente.
    expect(new Set(STATUS_ENCERRADOS)).toEqual(new Set(encerrados));
    expect(STATUS_ENCERRADOS).toHaveLength(encerrados.length);
  });
});

describe('partição de StatusRnc', () => {
  it('as duas listas particionam StatusRnc sem sobra nem sobreposição', () => {
    const todos = Object.values(StatusRnc);
    const emAberto = [...STATUS_EM_ABERTO];
    const encerrados = [...STATUS_ENCERRADOS];
    const uniao = [...emAberto, ...encerrados];

    // União = todos os status do enum. Nenhum fica de fora das duas listas.
    expect(new Set(uniao)).toEqual(new Set(todos));

    // Mesmo comprimento prova que nada foi contado duas vezes — junto com a
    // igualdade de conjuntos acima, é a definição de partição.
    expect(uniao).toHaveLength(todos.length);

    // Interseção vazia, dita explicitamente.
    const intersecao = emAberto.filter((status) => encerrados.includes(status));
    expect(intersecao).toEqual([]);

    // E os predicados concordam com as listas para TODO status do enum. Sem
    // esta varredura, um status novo poderia ser classificado por um `default`
    // implícito ("tudo que não conheço é encerrado") e ninguém perceberia.
    for (const status of todos) {
      expect(ehStatusEmAberto(status)).toBe(emAberto.includes(status));
      expect(ehStatusEncerrado(status)).toBe(encerrados.includes(status));
      expect(ehStatusEmAberto(status)).toBe(!ehStatusEncerrado(status));
    }
  });
});
