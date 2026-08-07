import { describe, it, expect } from 'vitest';

import { Papel } from '../../src/enums';
import type { UsuarioSessao } from '../../src/tipos';
import {
  podeVer,
  whereVisibilidade,
  type FiltroVisibilidade,
  type RncVisivel,
} from '../../src/visibilidade';

/**
 * Testes TDD da regra de visibilidade (@rnc/core, src/visibilidade) — E5 · T5.1.
 *
 * Escopo §5.2, literal:
 *
 *   COMUM           →  emitente = eu  OU  responsável = eu
 *   LÍDER DE SETOR  →  o acima, mais: setor do emitente = meu setor
 *                                  OU  setor do responsável = meu setor
 *   RGQ             →  tudo
 *
 * A regra existe em DUAS formas — `podeVer` (predicado, usado na UI e nas
 * asserções de acesso) e `whereVisibilidade` (cláusula Prisma, usada em toda
 * consulta). É a regra de segurança mais sensível do sistema depois da
 * autenticação, e o modo como um vazamento nasce na prática é as duas formas
 * divergirem: alguém corrige o `where` e esquece o predicado, ou o contrário.
 *
 * Por isso o caso que carrega o peso é o último — a varredura cruzada de 3
 * papéis × 8 RNC sintéticas, em que o resultado esperado NÃO é escrito à mão:
 * ele é derivado do próprio `where`, avaliado por um interpretador mínimo
 * definido aqui no teste. Ele não prova que a regra está certa sozinho (é para
 * isso que existem os casos 1–14); prova que as duas formas dizem a MESMA coisa.
 *
 * Duas invariantes que aparecem em vários casos:
 *
 * - **Negação por padrão.** Papel desconhecido (dado corrompido, enum futuro
 *   não tratado) cai no ramo de `COMUM`, nunca no do RGQ — mesma política de
 *   `podeAcessar` em `autenticacao/papeis.ts`.
 * - **`responsavelId` nulo nunca casa.** RNC ainda sem responsável não pode
 *   virar "minha" por acidente. No Prisma `null` não iguala valor; aqui a
 *   comparação é explícita, nas duas formas.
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

/**
 * Papel fora do enum — o dado corrompido ou o enum futuro ainda não tratado.
 * O cast é deliberado: é exatamente o valor que o `switch` não conhece.
 */
const DESCONHECIDO: UsuarioSessao = { ...COMUM, papel: 'DIRETORIA' as Papel };

/** RNC padrão: de gente de fora (`u9`/`s9`) e sem responsável designado. */
function rnc(alteracoes: Partial<RncVisivel> = {}): RncVisivel {
  return {
    emitenteId: 'u9',
    emitenteSetorId: 's9',
    responsavelId: null,
    responsavelSetorId: null,
    ...alteracoes,
  };
}

/**
 * Interpretador mínimo de `FiltroVisibilidade` — entende só o que a regra
 * produz: `{}` (nada restringe) e `OR` de igualdades.
 *
 * Reproduz a semântica do Prisma que importa aqui: campo nulo no documento
 * **não** casa com valor nenhum. Sem essa linha, a RNC sem responsável passaria
 * a ser "de todo mundo" na avaliação do teste e a varredura ficaria cega
 * justamente para o caso 10.
 */
function avaliarWhere(filtro: FiltroVisibilidade, documento: RncVisivel): boolean {
  const clausulas = filtro.OR;
  if (clausulas === undefined) return true;

  return clausulas.some((condicao) =>
    Object.entries(condicao).every(([campo, esperado]) => {
      const atual = documento[campo as keyof RncVisivel];
      if (atual === null || atual === undefined) return false;
      return atual === esperado;
    }),
  );
}

describe('podeVer — COMUM', () => {
  it('COMUM enxerga a RNC que ele mesmo emitiu', () => {
    const documento = rnc({ emitenteId: 'u1', emitenteSetorId: 's1' });

    expect(podeVer(COMUM, documento)).toBe(true);
  });

  it('COMUM enxerga a RNC de que ele é o responsável designado', () => {
    const documento = rnc({ responsavelId: 'u1', responsavelSetorId: 's1' });

    expect(podeVer(COMUM, documento)).toBe(true);
  });

  it('COMUM não enxerga RNC de um colega do mesmo setor', () => {
    // O setor igual é o que separa o comum do líder. Se este caso passar a
    // devolver `true`, a regra do líder vazou para todo mundo.
    const documento = rnc({ emitenteId: 'u9', emitenteSetorId: 's1' });

    expect(podeVer(COMUM, documento)).toBe(false);
  });

  it('COMUM não enxerga RNC em que não aparece', () => {
    const documento = rnc({ responsavelId: 'u8', responsavelSetorId: 's9' });

    expect(podeVer(COMUM, documento)).toBe(false);
  });
});

describe('podeVer — LIDER_SETOR', () => {
  it('LIDER enxerga RNC emitida por alguém do seu setor', () => {
    const documento = rnc({ emitenteId: 'u9', emitenteSetorId: 's1' });

    expect(podeVer(LIDER, documento)).toBe(true);
    // A mesma RNC continua invisível para o comum — é o acréscimo do papel,
    // não uma mudança do documento.
    expect(podeVer(COMUM, documento)).toBe(false);
  });

  it('LIDER enxerga RNC cuja tratativa está no seu setor', () => {
    const documento = rnc({ responsavelId: 'u8', responsavelSetorId: 's1' });

    expect(podeVer(LIDER, documento)).toBe(true);
  });

  it('LIDER não enxerga RNC de outro setor', () => {
    const documento = rnc({ responsavelId: 'u8', responsavelSetorId: 's9' });

    expect(podeVer(LIDER, documento)).toBe(false);
  });

  it('LIDER continua enxergando as RNC em que aparece pessoalmente', () => {
    // A regra do líder é ADITIVA: ele não troca as duas condições pessoais
    // pelas de setor. Uma RNC que ele mesmo emitiu, tramitando inteira fora do
    // setor dele, continua sendo dele.
    const documento = rnc({ emitenteId: 'u1', emitenteSetorId: 's9' });

    expect(podeVer(LIDER, documento)).toBe(true);
  });
});

describe('podeVer — RGQ', () => {
  it('RGQ enxerga qualquer RNC, inclusive sem responsável', () => {
    const documento = rnc({ responsavelId: null, responsavelSetorId: null });

    expect(podeVer(RGQ, documento)).toBe(true);
    // A mesma RNC não é visível para os outros dois — senão "enxerga tudo"
    // estaria sendo provado por um documento que qualquer um veria.
    expect(podeVer(COMUM, documento)).toBe(false);
    expect(podeVer(LIDER, documento)).toBe(false);
  });
});

describe('podeVer — bordas de dado', () => {
  it('RNC sem responsável não vira minha por acaso', () => {
    // `null` não casa com ninguém. Uma implementação que comparasse
    // `rnc.responsavelId === usuario.id` com ambos indefinidos, ou que usasse
    // `==`, entregaria toda RNC recém-aberta a quem não é do documento.
    const documento = rnc({
      emitenteId: 'u9',
      emitenteSetorId: 's9',
      responsavelId: null,
      responsavelSetorId: null,
    });

    expect(podeVer(COMUM, documento)).toBe(false);
    expect(podeVer(LIDER, documento)).toBe(false);
  });

  it('papel desconhecido cai na regra mais restritiva', () => {
    const doProprioSetor = rnc({ emitenteId: 'u9', emitenteSetorId: 's1' });
    const propria = rnc({ emitenteId: 'u1', emitenteSetorId: 's1' });

    // Nada de visibilidade de líder e, sobretudo, nada de visibilidade de RGQ.
    expect(podeVer(DESCONHECIDO, doProprioSetor)).toBe(false);
    // Mas o ramo restritivo ainda é o de COMUM — não é "não vê nada": a pessoa
    // continua enxergando o que emitiu, senão perderia acesso ao próprio
    // documento por um dado de cadastro estranho.
    expect(podeVer(DESCONHECIDO, propria)).toBe(true);

    // E o `where` acompanha o predicado: as duas condições pessoais, só.
    expect(whereVisibilidade(DESCONHECIDO)).toEqual(whereVisibilidade(COMUM));
    expect(whereVisibilidade(DESCONHECIDO).OR).toHaveLength(2);
  });
});

describe('whereVisibilidade', () => {
  it('whereVisibilidade do RGQ não impõe cláusula nenhuma', () => {
    const filtro = whereVisibilidade(RGQ);

    // `{}` e não `{ OR: [...] }`: qualquer condição aqui esconderia RNC do
    // perfil que precisa ver todas.
    expect(filtro).toEqual({});
    expect(Object.keys(filtro)).toEqual([]);
  });

  it('whereVisibilidade do COMUM tem exatamente as duas condições pessoais', () => {
    const filtro = whereVisibilidade(COMUM);

    expect(filtro).toEqual({
      OR: [{ emitenteId: 'u1' }, { responsavelId: 'u1' }],
    });
  });

  it('whereVisibilidade do LIDER acrescenta os dois campos de setor às duas pessoais', () => {
    const filtro = whereVisibilidade(LIDER);

    expect(filtro).toEqual({
      OR: [
        { emitenteId: 'u1' },
        { responsavelId: 'u1' },
        { emitenteSetorId: 's1' },
        { responsavelSetorId: 's1' },
      ],
    });
    // As duas primeiras são as MESMAS do comum, na mesma ordem: o líder soma,
    // não substitui.
    expect(filtro.OR?.slice(0, 2)).toEqual(whereVisibilidade(COMUM).OR);
  });
});

describe('coerência entre predicado e where', () => {
  it('o predicado e o where concordam para todo papel e toda RNC do conjunto', () => {
    // Oito documentos que cobrem as combinações que a regra distingue: minha,
    // do colega de setor, do meu setor com tratativa fora, de fora com
    // tratativa no meu setor, de fora inteira — com e sem responsável.
    const conjunto: readonly RncVisivel[] = [
      rnc({ emitenteId: 'u1', emitenteSetorId: 's1' }),
      rnc({
        emitenteId: 'u1',
        emitenteSetorId: 's1',
        responsavelId: 'u8',
        responsavelSetorId: 's9',
      }),
      rnc({ emitenteId: 'u2', emitenteSetorId: 's1' }),
      rnc({
        emitenteId: 'u2',
        emitenteSetorId: 's1',
        responsavelId: 'u8',
        responsavelSetorId: 's9',
      }),
      rnc({ emitenteId: 'u9', emitenteSetorId: 's9' }),
      rnc({
        emitenteId: 'u9',
        emitenteSetorId: 's9',
        responsavelId: 'u1',
        responsavelSetorId: 's1',
      }),
      rnc({
        emitenteId: 'u9',
        emitenteSetorId: 's9',
        responsavelId: 'u8',
        responsavelSetorId: 's1',
      }),
      rnc({
        emitenteId: 'u9',
        emitenteSetorId: 's9',
        responsavelId: 'u8',
        responsavelSetorId: 's9',
      }),
    ];

    const usuarios: readonly UsuarioSessao[] = [COMUM, LIDER, RGQ];
    const observados: boolean[] = [];
    const porPapel = new Map<Papel, boolean[]>();

    for (const usuario of usuarios) {
      const filtro = whereVisibilidade(usuario);
      const doPapel: boolean[] = [];

      for (const documento of conjunto) {
        const peloPredicado = podeVer(usuario, documento);
        const peloWhere = avaliarWhere(filtro, documento);

        // O esperado NÃO está escrito aqui: ele vem do outro lado da regra.
        expect(peloPredicado).toBe(peloWhere);
        doPapel.push(peloPredicado);
        observados.push(peloPredicado);
      }

      porPapel.set(usuario.papel, doPapel);
    }

    // O tamanho da varredura é fixado em número, não derivado do tamanho das
    // próprias listas: `observados.length === usuarios.length * conjunto.length`
    // continuaria verdadeiro se alguém apagasse documentos do conjunto — a
    // "prova de concordância" encolheria em silêncio até não provar nada.
    expect(usuarios).toHaveLength(3);
    expect(conjunto).toHaveLength(8);
    expect(observados).toHaveLength(24);

    // A varredura precisa ter exercitado os dois resultados — duas
    // implementações que devolvessem sempre `false` também "concordariam".
    // E não basta olhar a varredura inteira: para o RGQ o `where` é `{}` e o
    // interpretador devolve `true` sem avaliar condição nenhuma, então TODOS os
    // `true` poderiam vir dele. Os dois papéis cujo `OR` é de fato avaliado
    // precisam ter produzido os dois resultados.
    for (const papel of [Papel.COMUM, Papel.LIDER_SETOR]) {
      expect(porPapel.get(papel)).toHaveLength(8);
      expect(porPapel.get(papel)).toContain(true);
      expect(porPapel.get(papel)).toContain(false);
    }

    // E o RGQ enxerga o conjunto inteiro, sem exceção.
    expect(porPapel.get(Papel.RGQ)).toEqual(conjunto.map(() => true));
  });
});
