import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { Papel, StatusRnc, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

import { listarRnc, obterRnc } from '@/lib/consulta-rnc';
import { TAMANHO_PAGINA, lerFiltro } from '@/lib/filtros-rnc';

/**
 * Testes TDD das consultas de RNC (@rnc/web, lib/consulta-rnc) — E5 · T5.1 e
 * T5.2, casos 71 a 79 do plano.
 *
 * Montagem: mock central `createPrismaMock()` e **nada de `next/headers`** —
 * `listarRnc` e `obterRnc` recebem a sessão como parâmetro, justamente para
 * serem testáveis sem request e para que a página decida o que fazer sem
 * sessão (`lerSessao()` + `redirect('/login')`).
 *
 * Este arquivo cobre a invariante mais sensível da épica, depois da
 * autenticação: **toda** leitura de `Rnc` sai com a visibilidade no `where`.
 * Três armadilhas concretas estão ancoradas aqui:
 *
 * 1. **Composição por `AND`, nunca por espalhamento** (caso 73). O template
 *    antigo de `rnc-web.md` sugeria `where: { ...whereVisibilidade(u), ...f }`.
 *    Como o filtro de setor tem `OR` próprio, o espalhamento sobrescreveria o
 *    `OR` da visibilidade e o comum passaria a enxergar a empresa inteira — e
 *    só quando alguém usasse o filtro, que é o pior tipo de vazamento: o que
 *    não aparece no teste do caminho feliz.
 * 2. **`count` e `findMany` compartilham o mesmo `where`** (caso 76). Se a
 *    contagem esquecer o filtro, a paginação promete páginas que não existem;
 *    se esquecer a visibilidade, o total revela **quantas** RNC existem fora do
 *    alcance da pessoa.
 * 3. **`findFirst`, nunca `findUnique`** (caso 79). `findUnique` só aceita
 *    campo único no `where` — não aceita o `AND` composto —, então usá-lo
 *    obrigaria a largar a visibilidade e filtrar depois, em memória. Seria
 *    exatamente o vazamento que a épica existe para impedir.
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

const rncDb = prisma.rnc as unknown as DelegateMock;

/** Visão estrutural do `where` composto que as consultas montam. */
type WhereComposto = {
  AND?: Array<Record<string, unknown>>;
};

type SelectAninhado = { select?: Record<string, unknown> };

/** Visão estrutural do argumento passado ao delegate do Prisma. */
type ChamadaPrisma = {
  where?: WhereComposto;
  orderBy?: unknown;
  skip?: number;
  take?: number;
  select?: Record<string, SelectAninhado | boolean>;
};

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

/** Visibilidade esperada para o comum `u1` (a mesma de `whereVisibilidade`). */
const VISIBILIDADE_COMUM = { OR: [{ emitenteId: 'u1' }, { responsavelId: 'u1' }] };

/** Primeiro argumento da n-ésima chamada de um mock, com guarda explícita. */
function argumentoDaChamada(mock: Mock, indice = 0): ChamadaPrisma {
  const chamada = mock.mock.calls[indice];
  if (!chamada) {
    throw new Error(
      `esperava ao menos ${indice + 1} chamada(s) ao Prisma, houve ${mock.mock.calls.length}`,
    );
  }
  return chamada[0] as ChamadaPrisma;
}

/** O `AND` do `where`, provando que a composição existe antes de ler os ramos. */
function ramosDoWhere(chamada: ChamadaPrisma): Array<Record<string, unknown>> {
  const ramos = chamada.where?.AND;
  if (!Array.isArray(ramos)) {
    throw new Error(
      `esperava where.AND (composição por AND), recebido: ${JSON.stringify(chamada.where)}`,
    );
  }
  return ramos;
}

beforeEach(() => {
  vi.clearAllMocks();
  rncDb.findMany.mockResolvedValue([]);
  rncDb.count.mockResolvedValue(0);
  rncDb.findFirst.mockResolvedValue(null);
});

describe('listarRnc — visibilidade no where', () => {
  it('a lista do comum sai com a visibilidade no where', async () => {
    await listarRnc(COMUM, lerFiltro({}));

    const ramos = ramosDoWhere(argumentoDaChamada(rncDb.findMany));

    // A regra de §5.2 para o comum: emitente = eu OU responsável = eu. Filtrar
    // em memória depois da consulta (ou confiar na tela) deixaria a RNC alheia
    // trafegar até o servidor de renderização — e o total da paginação já
    // contaria o que a pessoa não pode ver.
    expect(ramos[0]).toEqual(VISIBILIDADE_COMUM);
  });

  it('a lista do RGQ não impõe cláusula de visibilidade', async () => {
    await listarRnc(RGQ, lerFiltro({}));

    const ramos = ramosDoWhere(argumentoDaChamada(rncDb.findMany));

    // RGQ enxerga tudo: o ramo de visibilidade é o objeto vazio. `Object.keys`
    // em vez de `toEqual({})` porque o `toEqual` ignora chaves `undefined` — um
    // `{ OR: undefined }` (que no Prisma também traria tudo, mas por acidente)
    // passaria despercebido.
    expect(Object.keys(ramos[0] ?? {})).toHaveLength(0);
  });

  it('filtro e visibilidade convivem sob AND, sem um apagar o outro', async () => {
    // Líder do setor `s1` filtrando pelo setor `s2`: os dois lados têm `OR`.
    await listarRnc(LIDER, lerFiltro({ setor: 's2' }));

    const ramos = ramosDoWhere(argumentoDaChamada(rncDb.findMany));

    // Dois ramos, e cada um com o SEU `OR` intacto. Este é o caso que impede a
    // armadilha do espalhamento: com `{ ...visibilidade, ...filtro }` haveria
    // um único `OR` — o do filtro —, o `AND` teria menos de dois ramos e o
    // líder passaria a enxergar RNC do setor `s2` inteiro, incluindo as que não
    // tocam nem ele nem o setor dele.
    expect(ramos).toHaveLength(2);

    const [visibilidade, filtro] = ramos as [
      { OR?: Array<Record<string, unknown>> },
      { OR?: Array<Record<string, unknown>> },
    ];

    // Ramo 1 — a regra do líder: as duas condições pessoais mais as duas de
    // setor, todas sobre o setor DELE (`s1`), não sobre o filtrado.
    expect(visibilidade.OR).toHaveLength(4);
    expect(visibilidade.OR).toContainEqual({ emitenteId: LIDER.id });
    expect(visibilidade.OR).toContainEqual({ responsavelId: LIDER.id });
    expect(visibilidade.OR).toContainEqual({ emitenteSetorId: 's1' });
    expect(visibilidade.OR).toContainEqual({ responsavelSetorId: 's1' });

    // Ramo 2 — o filtro pedido, sobre o setor `s2`, também com os dois lados.
    expect(filtro.OR).toHaveLength(2);
    expect(filtro.OR).toContainEqual({ emitenteSetorId: 's2' });
    expect(filtro.OR).toContainEqual({ responsavelSetorId: 's2' });
  });
});

describe('listarRnc — ordenação, paginação e campos', () => {
  it('a ordenação padrão é do mais antigo para o mais novo', async () => {
    await listarRnc(COMUM, lerFiltro({}));

    const chamada = argumentoDaChamada(rncDb.findMany);

    // §5.2: mais antigo primeiro. Não é preferência de leitura — é a ordem que
    // põe no topo o que está parado há mais tempo, que é o critério de urgência
    // da v1 (não há prazo formal, §12).
    expect(chamada.orderBy).toEqual({ dataAbertura: 'asc' });
  });

  it('a página pedida vira skip e take', async () => {
    await listarRnc(COMUM, lerFiltro({ pagina: '3' }));

    const chamada = argumentoDaChamada(rncDb.findMany);

    // Paginada desde o primeiro dia (§9). A página 3 pula as duas anteriores —
    // um `skip: pagina * TAMANHO_PAGINA` (sem o menos um) engoliria uma página
    // inteira de RNC sem ninguém perceber.
    expect(chamada.take).toBe(TAMANHO_PAGINA);
    expect(chamada.skip).toBe(2 * TAMANHO_PAGINA);
    expect(chamada.skip).toBe(40);
    expect(chamada.take).toBe(20);
  });

  it('a contagem total usa o mesmo where da listagem', async () => {
    await listarRnc(COMUM, lerFiltro({ status: StatusRnc.ABERTA }));

    const whereDaLista = argumentoDaChamada(rncDb.findMany).where;
    const whereDaContagem = argumentoDaChamada(rncDb.count).where;

    // Comparação entre os dois objetos capturados, e não contra um literal
    // escrito à mão: é o que prova que os dois vêm da MESMA construção. Se a
    // contagem esquecer o filtro, a paginação oferece páginas vazias; se
    // esquecer a visibilidade, o total conta RNC que a pessoa não pode ver.
    expect(rncDb.count).toHaveBeenCalledTimes(1);
    expect(whereDaContagem).toEqual(whereDaLista);

    // E o `where` comparado não é trivial — senão dois `{}` idênticos
    // satisfariam a igualdade acima sem nada estar composto.
    const ramos = ramosDoWhere(argumentoDaChamada(rncDb.findMany));
    expect(ramos).toHaveLength(2);
    expect(ramos[0]).toEqual(VISIBILIDADE_COMUM);
    expect(ramos[1]).toEqual({ status: StatusRnc.ABERTA });
  });

  it('a consulta não traz o hash de senha de ninguém', async () => {
    await listarRnc(COMUM, lerFiltro({}));

    const chamada = argumentoDaChamada(rncDb.findMany);
    const emitente = chamada.select?.emitente as SelectAninhado | undefined;
    const responsavel = chamada.select?.responsavel as SelectAninhado | undefined;

    // `select` explícito nas relações: a lista mostra o nome de quem emitiu e de
    // quem trata, e nada mais. Um `include: { emitente: true }` traria a linha
    // inteira de `Usuario` — com `senhaHash` — para dentro do payload do
    // Server Component.
    expect(Object.keys(emitente?.select ?? {}).sort()).toEqual(['nome', 'username']);
    expect(Object.keys(responsavel?.select ?? {}).sort()).toEqual(['nome', 'username']);
    expect(JSON.stringify(chamada)).not.toMatch(/senhaHash/);
  });
});

describe('obterRnc — o detalhe também filtra', () => {
  it('o detalhe aplica a visibilidade e devolve nulo quando não é visível', async () => {
    rncDb.findFirst.mockResolvedValue(null);

    const resultado = await obterRnc(COMUM, 'rnc-de-outro');

    // `null` sobe para a página, que responde `notFound()`. 404 e não
    // `/acesso-negado`: "existe, mas você não pode ver" já é informação sobre o
    // documento alheio.
    expect(resultado).toBeNull();

    const ramos = ramosDoWhere(argumentoDaChamada(rncDb.findFirst));

    // O id entra como mais um ramo do `AND`, ao lado da visibilidade — nunca no
    // lugar dela. Carregar por id e conferir a permissão depois, em memória, é
    // a forma clássica de o vazamento voltar por uma refatoração.
    expect(ramos).toHaveLength(2);
    expect(ramos[0]).toEqual(VISIBILIDADE_COMUM);
    expect(ramos[1]).toEqual({ id: 'rnc-de-outro' });
  });

  it('o detalhe usa findFirst, não findUnique', async () => {
    const linha = { id: 'rnc-1', numero: '0007/2026', status: StatusRnc.ABERTA };
    rncDb.findFirst.mockResolvedValue(linha);

    const doComum = await obterRnc(COMUM, 'rnc-1');
    const doRgq = await obterRnc(RGQ, 'rnc-1');

    // `findUnique` aceita apenas campo único no `where` — o `AND` composto não
    // cabe nele. Trocar `findFirst` por `findUnique` obrigaria a largar a
    // visibilidade da consulta, e é uma troca que parece inofensiva em revisão.
    expect(rncDb.findUnique).not.toHaveBeenCalled();
    expect(rncDb.findFirst).toHaveBeenCalledTimes(2);

    // O que o `findFirst` achou é o que sobe. Sem esta asserção, um `obterRnc`
    // que devolvesse `null` incondicionalmente passaria no arquivo inteiro — o
    // caso 78 espera `null` justamente porque o mock devolve `null`, e nenhum
    // outro caso observa o retorno.
    expect(doComum).toBe(linha);
    expect(doRgq).toBe(linha);

    // O RGQ também passa pela composição: o ramo de visibilidade dele é vazio,
    // mas o `id` continua sendo mais um ramo do `AND` — nunca o `where` inteiro.
    // Sem isto, um atalho "RGQ vê tudo, então busca direto por id" ficaria sem
    // cobertura e viraria o caminho por onde a composição se perde.
    const ramosRgq = ramosDoWhere(argumentoDaChamada(rncDb.findFirst, 1));
    expect(ramosRgq).toHaveLength(2);
    expect(Object.keys(ramosRgq[0] ?? {})).toHaveLength(0);
    expect(ramosRgq[1]).toEqual({ id: 'rnc-1' });
  });
});
