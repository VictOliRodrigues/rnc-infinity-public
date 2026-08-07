import { describe, it, expect } from 'vitest';

import { Papel } from '../../src/enums';
import type { UsuarioSessao } from '../../src/tipos';
import {
  podeVerRac,
  whereVisibilidadeRac,
  type FiltroVisibilidadeRac,
  type RacVisivel,
} from '../../src/visibilidade-rac';

/**
 * Testes TDD da visibilidade do RAC (@rnc/core, src/visibilidade-rac) —
 * E11 · T11.2–T11.5 (decisão 2 do plano), casos 13 a 20.
 *
 * **Espelha a visibilidade do RNC**, com uma diferença: o **eixo das ações**.
 * §9 do módulo, literal:
 *
 *   COMUM           →  responsável pelo processo = eu
 *                      OU responsável por alguma ação = eu
 *   LÍDER DE SETOR  →  o acima, mais:
 *                      setor do responsável pelo processo = meu setor
 *                      OU setor de alguma ação = meu setor
 *   RGQ             →  tudo
 *
 * Como no RNC, a regra existe em DUAS formas escritas separadamente — `podeVerRac`
 * (predicado) e `whereVisibilidadeRac` (cláusula Prisma) —, e o caso que carrega o
 * peso é a varredura cruzada (caso 19): o esperado não é escrito à mão, sai do
 * outro lado da regra, avaliado por um interpretador mínimo do `where`. Ele prova
 * que as duas formas dizem a MESMA coisa. O `acoes: { some: { … } }` é o filtro de
 * relação que o RNC não tinha.
 *
 * Invariantes herdadas: negação por padrão (papel desconhecido → ramo do comum,
 * nunca o do RGQ); campo nulo nunca casa.
 *
 * Funções puras: sem mock, sem banco, sem relógio.
 */

const COMUM: UsuarioSessao = {
  id: 'u1',
  username: 'ana',
  nome: 'Ana Lima',
  papel: Papel.COMUM,
  setorId: 's1',
};
const LIDER: UsuarioSessao = { ...COMUM, papel: Papel.LIDER_SETOR };
const RGQ: UsuarioSessao = { ...COMUM, papel: Papel.RGQ };
/** Papel fora do enum — o dado corrompido que o `switch` não conhece. */
const DESCONHECIDO: UsuarioSessao = { ...COMUM, papel: 'DIRETORIA' as Papel };

/** RAC padrão: processo de gente de fora (`u9`/`s9`) e sem ações. */
function rac(alteracoes: Partial<RacVisivel> = {}): RacVisivel {
  return {
    responsavelProcessoId: 'u9',
    responsavelProcessoSetorId: 's9',
    acoes: [],
    ...alteracoes,
  };
}

/**
 * Interpretador mínimo de `FiltroVisibilidadeRac` — entende só o que a regra
 * produz: `{}` (nada restringe), igualdades pessoais e `acoes: { some: {…} }`.
 *
 * Reproduz a semântica do Prisma que importa: campo nulo no documento não casa;
 * `some` exige ao menos uma linha de ação satisfazendo TODAS as condições dela.
 */
function avaliarWhereRac(filtro: FiltroVisibilidadeRac, documento: RacVisivel): boolean {
  const clausulas = filtro.OR;
  if (clausulas === undefined) return true;

  return clausulas.some((condicao) => {
    if ('acoes' in condicao) {
      const alvo = condicao.acoes.some as Record<string, unknown>;
      return documento.acoes.some((acao) =>
        Object.entries(alvo).every(([campo, esperado]) => {
          const atual = (acao as Record<string, unknown>)[campo];
          if (atual === null || atual === undefined) return false;
          return atual === esperado;
        }),
      );
    }

    return Object.entries(condicao).every(([campo, esperado]) => {
      const atual = (documento as Record<string, unknown>)[campo];
      if (atual === null || atual === undefined) return false;
      return atual === esperado;
    });
  });
}

describe('podeVerRac — COMUM', () => {
  it('o responsável pelo processo enxerga o próprio RAC', () => {
    // Caso 13.
    const documento = rac({ responsavelProcessoId: 'u1', responsavelProcessoSetorId: 's1' });

    expect(podeVerRac(COMUM, documento)).toBe(true);
  });

  it('o responsável de uma ação enxerga o RAC, mesmo com o processo de outro', () => {
    // Caso 14 — o eixo das ações. O processo é de `u9`; ele aparece só numa linha
    // do plano de ação, e isso já basta (§9).
    const documento = rac({
      responsavelProcessoId: 'u9',
      responsavelProcessoSetorId: 's9',
      acoes: [{ responsavelId: 'u1', setorId: 's9' }],
    });

    expect(podeVerRac(COMUM, documento)).toBe(true);
  });

  it('o comum não enxerga RAC alheio', () => {
    // Caso 15. Processo e ações todos de terceiros.
    const documento = rac({
      responsavelProcessoId: 'u9',
      responsavelProcessoSetorId: 's9',
      acoes: [{ responsavelId: 'u8', setorId: 's9' }],
    });

    expect(podeVerRac(COMUM, documento)).toBe(false);
  });
});

describe('podeVerRac — LIDER_SETOR', () => {
  it('enxerga por setor do responsável pelo processo', () => {
    // Caso 16a. Setor do processo = meu (`s1`); a mesma RAC é invisível ao comum.
    const documento = rac({ responsavelProcessoId: 'u9', responsavelProcessoSetorId: 's1' });

    expect(podeVerRac(LIDER, documento)).toBe(true);
    expect(podeVerRac(COMUM, documento)).toBe(false);
  });

  it('enxerga por setor de uma ação', () => {
    // Caso 16b. Nenhuma pessoa sou eu, mas uma ação corre no meu setor (`s1`).
    const documento = rac({
      responsavelProcessoId: 'u9',
      responsavelProcessoSetorId: 's9',
      acoes: [{ responsavelId: 'u8', setorId: 's1' }],
    });

    expect(podeVerRac(LIDER, documento)).toBe(true);
    expect(podeVerRac(COMUM, documento)).toBe(false);
  });

  it('não enxerga quando nenhum setor bate', () => {
    // Caso 16c — o outro lado: sem meu setor em lugar nenhum, o líder não vê.
    const documento = rac({
      responsavelProcessoId: 'u9',
      responsavelProcessoSetorId: 's9',
      acoes: [{ responsavelId: 'u8', setorId: 's9' }],
    });

    expect(podeVerRac(LIDER, documento)).toBe(false);
  });
});

describe('podeVerRac — RGQ e bordas', () => {
  it('o RGQ enxerga qualquer RAC, e o where dele não impõe cláusula', () => {
    // Caso 17.
    const documento = rac();

    expect(podeVerRac(RGQ, documento)).toBe(true);
    expect(whereVisibilidadeRac(RGQ)).toEqual({});
    expect(Object.keys(whereVisibilidadeRac(RGQ))).toEqual([]);
    // A mesma RAC não é visível para os outros dois — senão "enxerga tudo"
    // estaria sendo provado por um documento que qualquer um veria.
    expect(podeVerRac(COMUM, documento)).toBe(false);
    expect(podeVerRac(LIDER, documento)).toBe(false);
  });

  it('papel desconhecido cai no ramo do comum, nunca no do RGQ', () => {
    // Caso 20 — negação por padrão.
    const meuProcesso = rac({ responsavelProcessoId: 'u1', responsavelProcessoSetorId: 's9' });
    const doMeuSetor = rac({ responsavelProcessoId: 'u9', responsavelProcessoSetorId: 's1' });

    // Continua enxergando o que é dele pessoalmente…
    expect(podeVerRac(DESCONHECIDO, meuProcesso)).toBe(true);
    // …mas nada de visibilidade de líder e, sobretudo, nada de RGQ.
    expect(podeVerRac(DESCONHECIDO, doMeuSetor)).toBe(false);
    expect(whereVisibilidadeRac(DESCONHECIDO)).toEqual(whereVisibilidadeRac(COMUM));
  });
});

describe('whereVisibilidadeRac', () => {
  it('o do comum usa OR de processo e some(ação)', () => {
    // Caso 18 — a forma exata: pessoais primeiro (processo), depois o eixo das
    // ações com `some`.
    expect(whereVisibilidadeRac(COMUM)).toEqual({
      OR: [
        { responsavelProcessoId: 'u1' },
        { acoes: { some: { responsavelId: 'u1' } } },
      ],
    });
  });

  it('o do líder acrescenta os dois eixos de setor', () => {
    expect(whereVisibilidadeRac(LIDER)).toEqual({
      OR: [
        { responsavelProcessoId: 'u1' },
        { acoes: { some: { responsavelId: 'u1' } } },
        { responsavelProcessoSetorId: 's1' },
        { acoes: { some: { setorId: 's1' } } },
      ],
    });
    // As duas primeiras são as MESMAS do comum, na mesma ordem: o líder soma.
    expect(whereVisibilidadeRac(LIDER).OR?.slice(0, 2)).toEqual(
      whereVisibilidadeRac(COMUM).OR,
    );
  });
});

describe('coerência entre podeVerRac e whereVisibilidadeRac', () => {
  it('o predicado e o where concordam para todo papel e todo RAC do conjunto', () => {
    // Caso 19 — a varredura cruzada. Oito RAC que cobrem as combinações que a
    // regra distingue: processo meu; ação minha; nada meu; setor do processo meu;
    // setor de ação meu; processo meu com setor de fora; nada em lugar nenhum;
    // ação minha entre ações de terceiros.
    const conjunto: readonly RacVisivel[] = [
      rac({ responsavelProcessoId: 'u1', responsavelProcessoSetorId: 's1' }),
      rac({
        responsavelProcessoId: 'u9',
        responsavelProcessoSetorId: 's9',
        acoes: [{ responsavelId: 'u1', setorId: 's9' }],
      }),
      rac({
        responsavelProcessoId: 'u9',
        responsavelProcessoSetorId: 's9',
        acoes: [{ responsavelId: 'u8', setorId: 's9' }],
      }),
      rac({ responsavelProcessoId: 'u9', responsavelProcessoSetorId: 's1' }),
      rac({
        responsavelProcessoId: 'u9',
        responsavelProcessoSetorId: 's9',
        acoes: [{ responsavelId: 'u8', setorId: 's1' }],
      }),
      rac({ responsavelProcessoId: 'u1', responsavelProcessoSetorId: 's9' }),
      rac({ responsavelProcessoId: 'u9', responsavelProcessoSetorId: 's9' }),
      rac({
        responsavelProcessoId: 'u9',
        responsavelProcessoSetorId: 's9',
        acoes: [
          { responsavelId: 'u8', setorId: null },
          { responsavelId: 'u1', setorId: 's9' },
        ],
      }),
    ];

    const usuarios: readonly UsuarioSessao[] = [COMUM, LIDER, RGQ];
    const observados: boolean[] = [];
    const porPapel = new Map<Papel, boolean[]>();

    for (const usuario of usuarios) {
      const filtro = whereVisibilidadeRac(usuario);
      const doPapel: boolean[] = [];

      for (const documento of conjunto) {
        const peloPredicado = podeVerRac(usuario, documento);
        const peloWhere = avaliarWhereRac(filtro, documento);

        // O esperado NÃO está escrito aqui: vem do outro lado da regra.
        expect(peloPredicado).toBe(peloWhere);
        doPapel.push(peloPredicado);
        observados.push(peloPredicado);
      }

      porPapel.set(usuario.papel, doPapel);
    }

    // Tamanho fixado em número literal, não derivado do `length` das listas.
    expect(usuarios).toHaveLength(3);
    expect(conjunto).toHaveLength(8);
    expect(observados).toHaveLength(24);

    // Os dois papéis cujo `OR` é de fato avaliado precisam ter produzido os dois
    // resultados — para o RGQ o `where` é `{}` e o interpretador devolve `true`
    // sem avaliar condição, então nem todos os `true` podem vir dele.
    for (const papel of [Papel.COMUM, Papel.LIDER_SETOR]) {
      expect(porPapel.get(papel)).toHaveLength(8);
      expect(porPapel.get(papel)).toContain(true);
      expect(porPapel.get(papel)).toContain(false);
    }

    // E o RGQ enxerga o conjunto inteiro, sem exceção.
    expect(porPapel.get(Papel.RGQ)).toEqual(conjunto.map(() => true));
  });
});
