import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { Papel, whereVisibilidade, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

import { listarHistoricoDaRnc } from '@/lib/consulta-auditoria';

/**
 * Testes TDD da consulta do histórico (@rnc/web, lib/consulta-auditoria) —
 * E8 · T8.2.
 *
 * **Decisão do plano: quem enxerga a RNC enxerga a trilha dela.** §5.8 põe o
 * histórico dentro do detalhe sem qualificar perfil, e a regra de visibilidade
 * (§5.2) já é o filtro do documento inteiro. A consequência prática é que a
 * visibilidade entra **no `where`**, por filtro de relação — não é "o RGQ vê
 * tudo e os outros veem menos".
 *
 * ```ts
 * where: { rnc: { is: { AND: [whereVisibilidade(sessao), { id: rncId }] } } }
 * ```
 *
 * Esse `where` resolve três coisas de uma vez:
 *
 * 1. A regra fica **no banco**, nunca filtrada em memória — a mesma invariante
 *    que `lib/consulta-rnc.ts` sustenta para `prisma.rnc` desde E5.
 * 2. Linhas com `rncId: null` (login, cadastros de usuário e setor) **nunca**
 *    aparecem no histórico de RNC nenhuma, porque `is` não casa com relação
 *    ausente.
 * 3. RNC invisível devolve lista vazia em vez de vazar a existência do
 *    documento — a mesma política de `obterRnc` + `notFound()`.
 *
 * A invariante nova, que entra no "Não fazer" do reference doc:
 * **`prisma.logAuditoria` só é lido aqui.**
 */

vi.mock('@rnc/db', async () => {
  // Mock central e único do Prisma (regra do reference doc rnc-db).
  const { createPrismaMock } = await import('@rnc/db/test/prisma-mock');
  return { prisma: createPrismaMock() };
});

type DelegateMock = {
  findUnique: Mock;
  findFirst: Mock;
  findMany: Mock;
  count: Mock;
};

const logDb = prisma.logAuditoria as unknown as DelegateMock;
const rncDb = prisma.rnc as unknown as DelegateMock;

const COMUM: UsuarioSessao = {
  id: 'u1',
  username: 'jsilva',
  nome: 'João da Silva',
  papel: Papel.COMUM,
  setorId: 's1',
};

const LIDER: UsuarioSessao = {
  id: 'u2',
  username: 'mlider',
  nome: 'Marta Lima',
  papel: Papel.LIDER_SETOR,
  setorId: 's1',
};

const RGQ: UsuarioSessao = {
  id: 'u3',
  username: 'cqualidade',
  nome: 'Carla Nunes',
  papel: Papel.RGQ,
  setorId: 's9',
};

const ID_RNC = 'rnc-1';

/** Uma linha do log como o Prisma a devolveria. */
const EVENTO = {
  id: 'log-1',
  acao: 'RNC_ABERTA',
  criadoEm: new Date('2026-07-21T09:00:00Z'),
  detalhe: { numero: '0007/2026' },
  usuario: { nome: 'João da Silva', username: 'jsilva' },
};

/** Visão estrutural do argumento passado ao delegate do Prisma. */
type ChamadaPrisma = {
  where?: {
    rnc?: { is?: { AND?: Array<Record<string, unknown>> } };
  };
  orderBy?: Record<string, unknown>;
  select?: Record<string, unknown>;
};

/** Primeiro argumento da primeira chamada, com guarda explícita. */
function chamadaDoLog(): ChamadaPrisma {
  const chamada = logDb.findMany.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava uma consulta a prisma.logAuditoria, e não houve nenhuma');
  }
  return chamada[0] as ChamadaPrisma;
}

/**
 * Os ramos do `AND` dentro de `rnc.is`, provando que a composição existe antes
 * de ler o conteúdo. Um `where` sem o filtro de relação traria a trilha de
 * qualquer documento para quem soubesse o id.
 */
function ramosDaVisibilidade(): Array<Record<string, unknown>> {
  const ramos = chamadaDoLog().where?.rnc?.is?.AND;
  if (!Array.isArray(ramos)) {
    throw new Error(
      `esperava where.rnc.is.AND, recebido: ${JSON.stringify(chamadaDoLog().where)}`,
    );
  }
  return ramos;
}

beforeEach(() => {
  vi.clearAllMocks();
  logDb.findMany.mockResolvedValue([EVENTO]);
});

describe('listarHistoricoDaRnc — visibilidade no where', () => {
  it('comum enxerga o histórico da RNC que emitiu', async () => {
    const eventos = await listarHistoricoDaRnc(COMUM, ID_RNC);

    const ramos = ramosDaVisibilidade();

    // O esperado sai da PRÓPRIA regra do core, e não de um literal escrito à
    // mão: divergir de `whereVisibilidade` seria criar a segunda fonte da regra
    // de segurança — exatamente o que E5 existe para impedir.
    expect(ramos[0]).toEqual(whereVisibilidade(COMUM));
    expect(ramos[1]).toEqual({ id: ID_RNC });

    // Não vacuidade: o comum tem restrição de fato (o `OR` pessoal), e ela
    // chegou ao `where`.
    expect(ramos[0]).toEqual({ OR: [{ emitenteId: 'u1' }, { responsavelId: 'u1' }] });

    expect(eventos).toHaveLength(1);
    expect(eventos[0]?.id).toBe('log-1');
  });

  it('comum não enxerga o histórico de RNC alheia', async () => {
    // A RNC de outra pessoa não casa com o `is`, então o banco devolve vazio —
    // a lista vazia é indistinguível de "RNC sem histórico", que é o ponto:
    // nem a existência do documento vaza.
    logDb.findMany.mockResolvedValue([]);

    const eventos = await listarHistoricoDaRnc(COMUM, 'rnc-de-outro');

    expect(eventos).toEqual([]);
    // E a restrição foi mesmo enviada ao banco: uma implementação que filtrasse
    // em memória devolveria vazio aqui e vazaria em produção.
    expect(ramosDaVisibilidade()[0]).toEqual(whereVisibilidade(COMUM));
  });

  it('líder enxerga o histórico da RNC do seu setor', async () => {
    await listarHistoricoDaRnc(LIDER, ID_RNC);

    const filtro = ramosDaVisibilidade()[0] as { OR?: Array<Record<string, unknown>> };

    expect(filtro).toEqual(whereVisibilidade(LIDER));
    // §2: o líder enxerga o que é dele **mais** o do setor, como emitente ou
    // como responsável — quatro condições, não duas.
    expect(filtro.OR).toHaveLength(4);
    expect(filtro.OR).toContainEqual({ emitenteSetorId: 's1' });
    expect(filtro.OR).toContainEqual({ responsavelSetorId: 's1' });
  });

  it('líder não enxerga o histórico de RNC de outro setor', async () => {
    logDb.findMany.mockResolvedValue([]);

    const eventos = await listarHistoricoDaRnc(LIDER, 'rnc-de-outro-setor');

    expect(eventos).toEqual([]);
    expect(ramosDaVisibilidade()[0]).toEqual(whereVisibilidade(LIDER));
  });

  it('RGQ enxerga o histórico de qualquer RNC', async () => {
    const eventos = await listarHistoricoDaRnc(RGQ, ID_RNC);

    // `{}` para o RGQ, e não `{ OR: [] }`: a **ausência** de cláusula é o
    // mecanismo de "vê tudo". Um `OR` vazio não casaria com nada e o RGQ ficaria
    // sem histórico nenhum.
    expect(ramosDaVisibilidade()[0]).toEqual({});
    expect(whereVisibilidade(RGQ)).toEqual({});
    expect(eventos).toHaveLength(1);
  });

  it('RGQ não recebe eventos de outra RNC nem os sem RNC', async () => {
    await listarHistoricoDaRnc(RGQ, ID_RNC);

    const chamada = chamadaDoLog();

    // O único "não enxerga" possível para o RGQ. Duas coisas o garantem: o `id`
    // no `AND` recorta o documento, e o `is` — por ser filtro de **relação
    // presente** — deixa de fora toda linha com `rncId: null` (login, criação de
    // usuário, renomeação de setor). Sem o `is`, o histórico da RNC mostraria
    // os logins do sistema inteiro.
    expect(ramosDaVisibilidade()[1]).toEqual({ id: ID_RNC });
    expect(chamada.where?.rnc?.is).toBeDefined();
    expect(JSON.stringify(chamada.where)).not.toContain('rncId');
  });
});

describe('listarHistoricoDaRnc — forma da consulta', () => {
  it('ordena por criadoEm ascendente', async () => {
    await listarHistoricoDaRnc(RGQ, ID_RNC);

    // A ordem cronológica é o que faz a linha do tempo ser linha do tempo. Sem
    // `orderBy`, o Postgres devolve na ordem física, que muda com o vacuum.
    expect(chamadaDoLog().orderBy).toEqual({ criadoEm: 'asc' });
  });

  it('nunca traz senhaHash do autor', async () => {
    await listarHistoricoDaRnc(RGQ, ID_RNC);

    const select = chamadaDoLog().select ?? {};
    const usuario = select.usuario as { select?: Record<string, unknown> } | undefined;

    // `select` explícito na relação, e não `include: { usuario: true }`: a linha
    // inteira de `Usuario` traria `senhaHash` para dentro do payload do Server
    // Component. Só `nome` e `username`, que é o que o histórico exibe.
    expect(usuario?.select).toEqual({ nome: true, username: true });

    // E o `select` do próprio log é explícito também.
    expect(Object.keys(select).sort()).toEqual([
      'acao',
      'criadoEm',
      'detalhe',
      'id',
      'usuario',
    ]);
  });

  it('não consulta prisma.rnc para montar o histórico', async () => {
    await listarHistoricoDaRnc(RGQ, ID_RNC);

    // Uma consulta só. Carregar a RNC antes para "conferir a permissão" seria
    // reintroduzir a filtragem em memória que o filtro de relação evita — e
    // gastaria um round-trip por abertura do detalhe.
    expect(logDb.findMany).toHaveBeenCalledTimes(1);
    expect(rncDb.findFirst).not.toHaveBeenCalled();
    expect(rncDb.findMany).not.toHaveBeenCalled();
  });
});
