import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { GrupoPendencia, Papel, StatusRnc, type UsuarioSessao } from '@rnc/core';
import { prisma } from '@rnc/db';

import { listarMinhasPendencias } from '@/app/actions/pendencias';
import { contarPendencias, listarPendencias, rotaPendencia } from '@/lib/pendencias';
import { ErroNaoAutenticado, criarSessao } from '@/lib/sessao';

/**
 * Testes TDD das pendências (@rnc/web, lib/pendencias e
 * app/actions/pendencias) — E5 · T5.3, casos 80 a 89 do plano.
 *
 * O modal responde a uma pergunta diferente da lista: a lista é "o que eu
 * enxergo", o modal é **"o que eu preciso responder"**. É a frase literal de
 * §5.3 e ela tem uma consequência que o caso 81 ancora: a visibilidade ampliada
 * do líder de setor **não** entra no modal — ser líder não faz aparecer a
 * pendência dos outros.
 *
 * Três decisões do plano ficam presas aqui:
 *
 * - **O RGQ também tem `MINHA_TRATATIVA`, e ele vem primeiro** (decisão 1). O
 *   sistema permite designar um RGQ como responsável (§11, premissa 3, parte
 *   disso). Com apenas os dois grupos de §5.3, essa RNC não pertenceria a
 *   painel nenhum — não é "sem responsável" nem "aguardando verificação" — e a
 *   pendência existiria sem aparecer para ninguém.
 * - **O contador é UMA consulta**, para todos os perfis: os grupos são
 *   mutuamente exclusivos por status, então o `OR` dá o mesmo número que somar
 *   contagens separadas. O ícone fica no layout e roda em toda navegação.
 * - **Grupo vazio continua saindo da consulta** (caso 85). Quem oculta grupo
 *   sem item é o componente; a função devolve sempre a mesma forma, porque dado
 *   previsível é dado testável.
 *
 * Montagem: mock central do Prisma; `next/headers` com armazém de cookies falso
 * apenas por causa da **action** (casos 88 e 89) — `contarPendencias` e
 * `listarPendencias` recebem a sessão como parâmetro.
 */

const { armazemCookies } = vi.hoisted(() => {
  // Roda antes dos imports: `lib/sessao-token` monta o assinador a partir de
  // `SESSION_SECRET` e o Vitest não carrega o `.env`.
  process.env.SESSION_SECRET = 'segredo-de-sessao-para-teste-0001';
  process.env.SESSION_COOKIE_SECURE = 'false';

  type RegistroCookie = { name: string; value: string; opcoes: Record<string, unknown> };

  const mapa = new Map<string, RegistroCookie>();

  return {
    armazemCookies: {
      get(name: string): RegistroCookie | undefined {
        return mapa.get(name);
      },
      getAll(): RegistroCookie[] {
        return [...mapa.values()];
      },
      has(name: string): boolean {
        return mapa.has(name);
      },
      set(
        primeiro: string | ({ name: string; value: string } & Record<string, unknown>),
        valor?: string,
        opcoes?: Record<string, unknown>,
      ): void {
        if (typeof primeiro === 'string') {
          mapa.set(primeiro, { name: primeiro, value: valor ?? '', opcoes: opcoes ?? {} });
          return;
        }
        const { name, value, ...resto } = primeiro;
        mapa.set(name, { name, value, opcoes: resto });
      },
      delete(name: string): void {
        mapa.delete(name);
      },
      zerar(): void {
        mapa.clear();
      },
    },
  };
});

vi.mock('next/headers', () => ({
  cookies: async () => armazemCookies,
}));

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
const usuarioDb = prisma.usuario as unknown as DelegateMock;

type Condicao = Record<string, unknown>;
type WhereComposto = { AND?: Array<Condicao & { OR?: Condicao[] }> };
type ChamadaPrisma = { where?: WhereComposto; orderBy?: unknown };

type GrupoListado = { grupo: string; itens: unknown[] };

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

/** Argumento da n-ésima chamada de um mock, com guarda explícita. */
function argumentoDaChamada(mock: Mock, indice = 0): ChamadaPrisma {
  const chamada = mock.mock.calls[indice];
  if (!chamada) {
    throw new Error(
      `esperava ao menos ${indice + 1} chamada(s) ao Prisma, houve ${mock.mock.calls.length}`,
    );
  }
  return chamada[0] as ChamadaPrisma;
}

/** Os ramos do `AND` — prova que a composição existe antes de ler cada lado. */
function ramosDoWhere(chamada: ChamadaPrisma): Array<Condicao & { OR?: Condicao[] }> {
  const ramos = chamada.where?.AND;
  if (!Array.isArray(ramos)) {
    throw new Error(
      `esperava where.AND (composição por AND), recebido: ${JSON.stringify(chamada.where)}`,
    );
  }
  return ramos;
}

/** O `OR` dos grupos de pendência (segundo ramo do `AND` do contador). */
function condicoesDosGrupos(chamada: ChamadaPrisma): Condicao[] {
  const ramos = ramosDoWhere(chamada);
  const grupos = ramos[1]?.OR;
  if (!Array.isArray(grupos)) {
    throw new Error(
      `esperava o OR dos grupos no segundo ramo do AND, recebido: ${JSON.stringify(ramos[1])}`,
    );
  }
  return grupos;
}

/** Abre uma sessão real (token assinado + cookie) para o teste da action. */
async function autenticarComo(usuario: UsuarioSessao): Promise<void> {
  usuarioDb.findUnique.mockResolvedValue({
    ...usuario,
    ativo: true,
    precisaTrocarSenha: false,
  });
  await criarSessao(usuario.id);
}

beforeEach(() => {
  vi.clearAllMocks();
  armazemCookies.zerar();
  rncDb.findMany.mockResolvedValue([]);
  rncDb.count.mockResolvedValue(0);
});

describe('contarPendencias — o número do sino', () => {
  it('o contador do comum conta só a tratativa dele', async () => {
    await contarPendencias(COMUM);

    expect(rncDb.count).toHaveBeenCalledTimes(1);
    const grupos = condicoesDosGrupos(argumentoDaChamada(rncDb.count));

    // Um único grupo: a tratativa que ESTA pessoa precisa responder. RNC que ela
    // emitiu e está esperando o RGQ designar não é pendência dela — apareceria
    // como trabalho que ela não pode fazer, e o contador viraria ruído.
    expect(grupos).toEqual([
      { status: StatusRnc.EM_TRATATIVA, responsavelId: COMUM.id },
    ]);
  });

  it('o contador do líder não conta as pendências do setor', async () => {
    await contarPendencias(LIDER);

    const grupos = condicoesDosGrupos(argumentoDaChamada(rncDb.count));

    // §5.3, literal: "ser líder não faz o modal mostrar pendência dos outros".
    // A asserção é sobre o ramo dos GRUPOS, não sobre o `where` inteiro — o
    // ramo da visibilidade do líder tem, sim, as condições de setor, e é isso
    // que faz a lista dele ser maior que a do comum. Confundir os dois ramos
    // encheria o sino do líder com trabalho de outra pessoa.
    expect(grupos).toEqual([
      { status: StatusRnc.EM_TRATATIVA, responsavelId: LIDER.id },
    ]);
    expect(JSON.stringify(grupos)).not.toMatch(/SetorId/);
  });

  it('o contador do RGQ cobre os três grupos numa consulta só', async () => {
    rncDb.count.mockResolvedValue(7);

    const total = await contarPendencias(RGQ);

    // UMA ida ao banco, não três: o contador roda em toda navegação (fica no
    // layout). Os grupos são mutuamente exclusivos por status, então o `OR` dá
    // o mesmo número que somar contagens separadas, sem contagem dupla.
    expect(rncDb.count).toHaveBeenCalledTimes(1);
    expect(total).toBe(7);

    const grupos = condicoesDosGrupos(argumentoDaChamada(rncDb.count));

    // Três condições — inclusive a pessoal (decisão 1). Com duas, a RNC de um
    // RGQ designado como responsável não entraria em contador nenhum.
    expect(grupos).toHaveLength(3);
    expect(grupos).toContainEqual({ status: StatusRnc.EM_TRATATIVA, responsavelId: RGQ.id });
    expect(grupos).toContainEqual({ status: StatusRnc.ABERTA, responsavelId: null });
    expect(grupos).toContainEqual({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
  });

  it('o contador combina a visibilidade sob AND', async () => {
    await contarPendencias(COMUM);

    const ramos = ramosDoWhere(argumentoDaChamada(rncDb.count));

    // "Sem exceção" vale também para a contagem: o `where` do contador é
    // `{ AND: [visibilidade, { OR: grupos }] }`. Espalhar os dois num objeto só
    // faria o `OR` dos grupos sobrescrever o `OR` da visibilidade.
    expect(ramos).toHaveLength(2);
    expect(ramos[0]).toEqual({
      OR: [{ emitenteId: COMUM.id }, { responsavelId: COMUM.id }],
    });
  });
});

describe('listarPendencias — o conteúdo do modal', () => {
  it('a listagem devolve os grupos na ordem do perfil, cada um do mais antigo primeiro', async () => {
    const grupos = (await listarPendencias(RGQ)) as unknown as GrupoListado[];

    // A ordem é a de `pendenciasDe`: o grupo pessoal primeiro, porque é o único
    // em que o RGQ é pessoalmente o gargalo.
    expect(grupos.map((g) => g.grupo)).toEqual([
      GrupoPendencia.MINHA_TRATATIVA,
      GrupoPendencia.SEM_RESPONSAVEL,
      GrupoPendencia.AGUARDANDO_VERIFICACAO,
    ]);

    // Uma consulta por grupo, todas do mais antigo para o mais novo: o modal
    // existe para dizer o que está esperando há mais tempo.
    expect(rncDb.findMany).toHaveBeenCalledTimes(3);

    // E cada consulta leva o `where` do SEU grupo, na mesma ordem. Sem isto, a
    // ordem estaria provada só pelos rótulos, que vêm de `pendenciasDe` — duas
    // consultas trocadas de lugar (itens exibidos sob o grupo errado) passariam
    // batido. `ramosDoWhere` ainda cobra a composição por `AND`: é a única
    // asserção do arquivo que exige a visibilidade também nesta listagem.
    const wheresEsperados = [
      { status: StatusRnc.EM_TRATATIVA, responsavelId: RGQ.id },
      { status: StatusRnc.ABERTA, responsavelId: null },
      { status: StatusRnc.AGUARDANDO_VERIFICACAO },
    ];
    for (let indice = 0; indice < 3; indice += 1) {
      const chamada = argumentoDaChamada(rncDb.findMany, indice);
      expect(chamada.orderBy).toEqual({ dataAbertura: 'asc' });
      expect(ramosDoWhere(chamada)[1]).toEqual(wheresEsperados[indice]);
    }
  });

  it('grupo sem itens continua saindo da consulta', async () => {
    rncDb.findMany.mockResolvedValue([]);

    const grupos = (await listarPendencias(RGQ)) as unknown as GrupoListado[];

    // Forma previsível: três grupos, todos presentes, todos com `itens: []`.
    // Quem some com o grupo vazio é o componente (e só quando algum outro tem
    // item). Filtrar aqui deixaria o teste do componente sem como produzir o
    // caso "todos vazios", que é o estado mais comum do modal.
    expect(grupos).toHaveLength(3);
    for (const grupo of grupos) {
      expect(grupo.itens).toEqual([]);
    }
  });

  it('RGQ designado como responsável recebe a própria RNC no grupo pessoal', async () => {
    const minhaRnc = { id: 'r1', numero: '0007/2026', status: StatusRnc.EM_TRATATIVA };

    // Despacho pelo formato do `where` (regra do reference doc): um
    // `mockResolvedValue` único devolveria a mesma linha para os três grupos e
    // mascararia justamente a associação grupo → resultado que este caso testa.
    rncDb.findMany.mockImplementation(async (argumento: unknown) => {
      const where = JSON.stringify((argumento as ChamadaPrisma | undefined)?.where ?? {});
      return where.includes(StatusRnc.EM_TRATATIVA) ? [minhaRnc] : [];
    });

    const grupos = (await listarPendencias(RGQ)) as unknown as GrupoListado[];
    const pessoal = grupos.find((g) => g.grupo === GrupoPendencia.MINHA_TRATATIVA);
    const outros = grupos.filter((g) => g.grupo !== GrupoPendencia.MINHA_TRATATIVA);

    // Decisão 1: sem este grupo, a RNC que o próprio RGQ precisa tratar não
    // apareceria em painel nenhum — nem no dele, nem no de mais ninguém.
    expect(pessoal?.itens).toEqual([minhaRnc]);
    for (const grupo of outros) {
      expect(grupo.itens).toEqual([]);
    }
  });
});

describe('rotaPendencia — o destino do clique', () => {
  // E7 fecha a decisão que este bloco vem registrando desde E5. Naquela época
  // §5.3 já pedia "leva direto à tela de preenchimento", mas nenhuma dessas
  // telas existia e os três grupos caíam no detalhe. E6 ligou a tratativa; E7
  // liga a verificação. Sobra `SEM_RESPONSAVEL` no detalhe — e ele fica lá para
  // sempre, porque a designação é um modal **do** detalhe (§5.5), não uma tela.
  // É essa divergência definitiva que justifica a função continuar sendo o ponto
  // único do destino do modal.
  it('a pendência da minha tratativa leva direto ao preenchimento', () => {
    // §5.3, agora cumprido: "clicar leva direto à tela de preenchimento". O `id`
    // entra no caminho, e o destino é o MESMO de `rotaAcao(TRATAR, id)` — o
    // clique da pendência e o botão do detalhe abrem a mesma tela.
    expect(rotaPendencia(GrupoPendencia.MINHA_TRATATIVA, 'r1')).toBe('/rnc/r1/tratativa');
    expect(rotaPendencia(GrupoPendencia.MINHA_TRATATIVA, 'r2')).toBe('/rnc/r2/tratativa');
  });

  it('a pendência de verificação leva à tela de verificação', () => {
    // §5.3 cumprido também para o RGQ: a fila de verificação é a dele, e o
    // clique agora abre a tela onde ele reinspeciona e assina (§5.7), em vez de
    // parar no detalhe para procurar o botão. O destino é o MESMO de
    // `rotaAcao(VERIFICAR, id)` — os dois precisam concordar.
    expect(rotaPendencia(GrupoPendencia.AGUARDANDO_VERIFICACAO, 'r1')).toBe(
      '/rnc/r1/verificacao',
    );
    expect(rotaPendencia(GrupoPendencia.AGUARDANDO_VERIFICACAO, 'r2')).toBe(
      '/rnc/r2/verificacao',
    );
  });

  it('a designação continua caindo no detalhe', () => {
    // O único grupo que fica no detalhe, e fica para sempre: a designação é um
    // modal **do** detalhe (§5.5), não uma tela própria. Apontar para
    // `/rnc/[id]/designacao` daria 404.
    expect(rotaPendencia(GrupoPendencia.SEM_RESPONSAVEL, 'r1')).toBe('/rnc/r1');

    // Contraste obrigatório: uma implementação que mandasse tudo para o detalhe
    // passaria neste caso isolado.
    expect(rotaPendencia(GrupoPendencia.SEM_RESPONSAVEL, 'r1')).not.toBe(
      rotaPendencia(GrupoPendencia.MINHA_TRATATIVA, 'r1'),
    );
  });

  it('os três grupos levam a destinos distintos', () => {
    const grupos = Object.values(GrupoPendencia);
    const destinos = grupos.map((grupo) => rotaPendencia(grupo, 'r1'));

    // Âncora literal: `toHaveLength(grupos.length)` seria verde com o enum
    // vazio, e é esse o buraco que este caso existe para tapar.
    expect(grupos).toHaveLength(3);
    expect(destinos).toHaveLength(3);

    // Três destinos diferentes entre si. O `switch` da função tem um `default`
    // que devolve o detalhe: um grupo que caísse nele por engano (entrada nova
    // sem `case` próprio, ou dois `case` empilhados por copiar/colar) sumiria
    // aqui em silêncio, e o clique levaria a pessoa à tela errada.
    expect(new Set(destinos).size).toBe(3);

    // E nenhum deles fica vazio ou fora do documento certo.
    for (const destino of destinos) {
      expect(destino.startsWith('/rnc/r1')).toBe(true);
    }
  });
});

describe('listarMinhasPendencias — a action do modal', () => {
  it('a action exige sessão', async () => {
    expect(armazemCookies.getAll()).toHaveLength(0);

    // Ancorado por TIPO: um `rejects.toThrow()` solto seria satisfeito por
    // qualquer erro (um `TypeError` de sessão indefinida, por exemplo) e a
    // guarda de autenticação nunca seria provada. É o primeiro passo da espinha
    // obrigatória da action.
    await expect(listarMinhasPendencias()).rejects.toThrow(ErroNaoAutenticado);
    expect(rncDb.findMany).not.toHaveBeenCalled();
  });

  it('a action não aceita usuário alvo vindo do cliente', async () => {
    await autenticarComo(COMUM);

    // Chamada com argumento arbitrário: server action é um endpoint HTTP, e
    // qualquer um pode postar o que quiser para ela.
    const comAlvo = listarMinhasPendencias as unknown as (alvo: unknown) => Promise<unknown>;
    await comAlvo({ usuarioId: 'u-intruso', responsavelId: 'u-intruso' });

    const chamadas = rncDb.findMany.mock.calls.map((chamada) => JSON.stringify(chamada[0]));
    expect(chamadas.length).toBeGreaterThan(0);
    for (const chamada of chamadas) {
      // O id vem da SESSÃO. Aceitar um alvo do cliente deixaria qualquer um
      // listar a fila de trabalho alheia — inclusive números de RNC que a regra
      // de visibilidade esconde.
      expect(chamada).toContain(COMUM.id);
      expect(chamada).not.toContain('u-intruso');
    }

    // E a condição do grupo é montada com o id da sessão, não com o que veio na
    // chamada. (Aqui o segundo ramo do `AND` é o `where` do grupo em si — o
    // `OR` de grupos só existe na consulta de contagem, que é uma só.)
    const ramos = ramosDoWhere(argumentoDaChamada(rncDb.findMany));
    expect(ramos[1]).toEqual({
      status: StatusRnc.EM_TRATATIVA,
      responsavelId: COMUM.id,
    });
  });
});
