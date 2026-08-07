import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { Papel, whereVisibilidadeRac, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

import { listarRacs, listarRacsDoRnc, obterRac } from '@/lib/consulta-rac';
import { lerFiltroRac, whereFiltroRac } from '@/lib/filtros-rac';

/**
 * Testes TDD da lista de RAC originados por um RNC (@rnc/web, lib/consulta-rac)
 * — E11 · T11.1.
 *
 * §8 do escopo do módulo RAC: o detalhe do RNC passa a **mostrar o(s) RAC(s)
 * gerado(s)**. `listarRacsDoRnc(rncId)` é a leitura que sustenta isso — busca os
 * RAC cujo `rncOrigemId` aponta para este RNC, trazendo só o número, o status e
 * o id (para o link do detalhe do RAC, que chega no Plano 2).
 *
 * **Sem visibilidade de RAC, e é deliberado** (regra de negócio do plano): quem
 * chega ao detalhe do RNC **já passou** pela visibilidade do RNC (`obterRnc`
 * respondeu não-nulo). Mostrar "este RNC originou o RAC X (status Y)" é a
 * referência que §8 pede, do mesmo naipe que o antigo `numeroRac` texto.
 * Atravessar para o **detalhe** do RAC é que aplica a visibilidade do RAC — e
 * essa tela é do Plano 2. Por isso este arquivo NÃO espera `whereVisibilidade`
 * no `where`: só o `rncOrigemId`.
 *
 * Em pré-produção nenhum RAC tem `rncOrigemId` ainda, então a seção nasce
 * **vazia** — o caso 17 fixa que isso é resposta legítima, não erro.
 *
 * Montagem: mock central `createPrismaMock()` (regra do reference doc
 * `rnc-db.md` — nunca mock inline).
 */

vi.mock('@rnc/db', async () => {
  const { createPrismaMock } = await import('@rnc/db/test/prisma-mock');
  return { prisma: createPrismaMock() };
});

type DelegateMock = { findMany: Mock; findFirst: Mock; count: Mock };

const racDb = prisma.rac as unknown as DelegateMock;

/** Sessão comum — visibilidade de RAC é aplicada no `where`, nunca no cliente. */
const COMUM: UsuarioSessao = {
  id: 'u1',
  username: 'ana',
  nome: 'Ana Lima',
  papel: Papel.COMUM,
  setorId: 's1',
};

type ChamadaPrisma = {
  where?: Record<string, unknown>;
  select?: Record<string, unknown>;
  orderBy?: unknown;
};

/** Primeiro argumento da primeira chamada de um mock, com guarda explícita. */
function argumentoDaChamada(mock: Mock): ChamadaPrisma {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao Prisma, e não houve nenhuma');
  }
  return chamada[0] as ChamadaPrisma;
}

beforeEach(() => {
  vi.clearAllMocks();
  racDb.findMany.mockResolvedValue([]);
  racDb.findFirst.mockResolvedValue(null);
  racDb.count.mockResolvedValue(0);
});

describe('listarRacsDoRnc', () => {
  it('consulta os RAC pelo RNC de origem, com número, status e ordem estável', async () => {
    const linhas = [
      { id: 'rac-1', numero: 'RAC 0003/2026', status: 'ABERTO' },
      { id: 'rac-2', numero: 'RAC 0005/2026', status: 'EM_TRATAMENTO' },
    ];
    racDb.findMany.mockResolvedValue(linhas);

    const resultado = await listarRacsDoRnc('rnc-1');

    const chamada = argumentoDaChamada(racDb.findMany);

    // Filtra pelo vínculo real (§8): `rncOrigemId = este RNC`. Sem visibilidade
    // de RAC — quem vê o RNC já passou pela visibilidade dele.
    expect(chamada.where).toEqual({ rncOrigemId: 'rnc-1' });

    // Só o necessário para a seção "Ações corretivas originadas": número, status
    // e id (o link para o detalhe do RAC, que chega no Plano 2). `select`
    // explícito, não `include`, para não trazer a linha inteira do RAC.
    expect(Object.keys(chamada.select ?? {}).sort()).toEqual(['id', 'numero', 'status']);

    // Ordem estável, do mais antigo para o mais novo — a mesma da lista de RNC.
    expect(chamada.orderBy).toEqual({ criadoEm: 'asc' });

    // O que o `findMany` achou é o que sobe: sem esta asserção, um
    // `listarRacsDoRnc` que devolvesse `[]` incondicionalmente passaria no caso
    // 17 e mascararia o caminho feliz.
    expect(resultado).toBe(linhas);
  });

  it('devolve lista vazia quando o RNC não originou nenhum RAC', async () => {
    racDb.findMany.mockResolvedValue([]);

    // Em pré-produção nenhum RAC tem `rncOrigemId` ainda — a seção nasce vazia.
    // É plumbing à frente do dado, e lista vazia é resposta legítima, não erro.
    const resultado = await listarRacsDoRnc('rnc-sem-rac');

    expect(resultado).toEqual([]);
    expect(racDb.findMany).toHaveBeenCalledTimes(1);
  });
});

/**
 * Leitura do RAC com visibilidade (@rnc/web, lib/consulta-rac) — E11 · T11.2–T11.5
 * (decisão 2 do plano), casos 48 e 49.
 *
 * `listarRacs` e `obterRac` são as DUAS leituras do RAC do sistema (espelho de
 * `consulta-rnc.ts`): toda página passa por elas, e as duas compõem a
 * visibilidade no `where` com **`AND`, nunca por espalhamento**. `obterRac` usa
 * `findFirst` (o `where` composto que `findUnique` não aceita) — fora da
 * visibilidade responde `null`, que a página traduz em `notFound()`.
 */
describe('listarRacs — visibilidade e filtro no where', () => {
  it('compõe visibilidade e filtro com AND, no mesmo objeto de findMany e count', async () => {
    // Caso 48. O filtro por forma de detecção e status é do RAC; a visibilidade é
    // a de §9. O esperado é derivado das próprias funções puras, não de um literal.
    const filtro = lerFiltroRac({ status: 'ABERTO', forma: 'AUDITORIA_INTERNA' });
    racDb.findMany.mockResolvedValue([{ id: 'rac-1' }]);
    racDb.count.mockResolvedValue(1);

    await listarRacs(COMUM, filtro);

    const whereFindMany = (racDb.findMany.mock.calls[0]?.[0] as { where?: unknown })?.where;
    const whereCount = (racDb.count.mock.calls[0]?.[0] as { where?: unknown })?.where;

    expect(whereFindMany).toEqual({
      AND: [whereVisibilidadeRac(COMUM), whereFiltroRac(filtro)],
    });
    // O MESMO objeto vai para as duas consultas: se a contagem esquecesse a
    // visibilidade, o total revelaria quantos RAC existem fora do alcance.
    expect(whereCount).toBe(whereFindMany);
  });
});

describe('obterRac — findFirst com a visibilidade no where', () => {
  it('carrega por id com a visibilidade ao lado, e devolve null fora dela', async () => {
    // Caso 49.
    racDb.findFirst.mockResolvedValue({ id: 'rac-1', numero: 'RAC 0001/2026' });

    const encontrado = await obterRac(COMUM, 'rac-1');

    const chamada = racDb.findFirst.mock.calls[0]?.[0] as { where?: unknown };
    expect(chamada.where).toEqual({
      AND: [whereVisibilidadeRac(COMUM), { id: 'rac-1' }],
    });
    expect(encontrado).toMatchObject({ id: 'rac-1' });

    // Fora da visibilidade (ou inexistente): `findFirst` devolve `null`, e a
    // página responde `notFound()` — nunca `/acesso-negado`, que confirmaria a
    // existência de um RAC alheio.
    racDb.findFirst.mockResolvedValue(null);
    expect(await obterRac(COMUM, 'rac-oculto')).toBeNull();
  });
});
