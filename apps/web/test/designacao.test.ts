import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { Papel } from '@rnc/core';
import { prisma } from '@rnc/db';

import { listarCandidatosDesignacao } from '@/lib/designacao';

/**
 * Testes TDD dos candidatos do modal de designação (@rnc/web, lib/designacao) —
 * E6 · T6.1, casos 54 a 57 do plano.
 *
 * §5.5: "modal simples: seleciona a **pessoa responsável** — o setor vem do
 * cadastro dela e pode ser ajustado". Este módulo monta as duas listas que o
 * modal oferece: candidatos e setores.
 *
 * **Qualquer perfil pode ser designado**, inclusive o RGQ (§11, premissa 3 — e o
 * grupo `MINHA_TRATATIVA` do RGQ, de E5, depende disso). O que filtra é
 * `ativo`, nunca `papel`.
 *
 * Montagem: mock central do Prisma, e **nada de `next/headers`** — a função não
 * lê sessão. O mock não é um `mockResolvedValue` cru: ele **aplica** `where`,
 * `orderBy` e `select` sobre uma tabela falsa. É o que dá dentes aos casos — uma
 * implementação que esquecesse `ativo: true`, `orderBy` ou o `select` explícito
 * receberia de volta a tabela inteira, sem ordem e com `senhaHash`, e as
 * asserções sobre o RESULTADO falhariam. Com um `mockResolvedValue` fixo, todas
 * elas passariam sem que a consulta existisse.
 */

vi.mock('@rnc/db', async () => {
  // Mock central e único do Prisma (regra do reference doc rnc-db).
  const { createPrismaMock } = await import('@rnc/db/test/prisma-mock');
  return { prisma: createPrismaMock() };
});

type DelegateMock = { findMany: Mock };

const usuarioDb = prisma.usuario as unknown as DelegateMock;
const setorDb = prisma.setor as unknown as DelegateMock;

type Linha = Record<string, unknown>;

type ArgumentoConsulta = {
  where?: Record<string, unknown>;
  orderBy?: Record<string, 'asc' | 'desc'>;
  select?: Record<string, unknown>;
};

/** Hash que jamais pode sair da camada de dados (§8). */
const HASH_ARMAZENADO = '$argon2id$v=19$hash-que-nao-pode-vazar';

/**
 * A tabela `Usuario` falsa, com a linha inteira — inclusive `senhaHash`.
 *
 * Os nomes estão **fora de ordem alfabética** de propósito (caso 57), e há um
 * inativo (caso 54). Perfis diferentes de propósito: designar não filtra por
 * papel.
 */
const USUARIOS: Linha[] = [
  {
    id: 'u-maria',
    username: 'msouza',
    nome: 'Maria Souza',
    papel: Papel.COMUM,
    setorId: 's-manutencao',
    senhaHash: HASH_ARMAZENADO,
    ativo: true,
    setor: { id: 's-manutencao', nome: 'Manutenção', ativo: true },
  },
  {
    id: 'u-ana',
    username: 'apaula',
    nome: 'Ana Paula',
    papel: Papel.RGQ,
    setorId: 's-qualidade',
    senhaHash: HASH_ARMAZENADO,
    ativo: true,
    setor: { id: 's-qualidade', nome: 'Gestão da Qualidade', ativo: true },
  },
  {
    id: 'u-carlos',
    username: 'cmendes',
    nome: 'Carlos Mendes',
    papel: Papel.LIDER_SETOR,
    setorId: 's-producao',
    senhaHash: HASH_ARMAZENADO,
    ativo: true,
    setor: { id: 's-producao', nome: 'Produção', ativo: true },
  },
  {
    id: 'u-inativo',
    username: 'pinativo',
    nome: 'Pedro Inativo',
    papel: Papel.COMUM,
    setorId: 's-manutencao',
    senhaHash: HASH_ARMAZENADO,
    ativo: false,
    setor: { id: 's-manutencao', nome: 'Manutenção', ativo: true },
  },
];

const SETORES: Linha[] = [
  { id: 's-manutencao', nome: 'Manutenção', ativo: true },
  { id: 's-desativado', nome: 'Expedição', ativo: false },
  { id: 's-producao', nome: 'Produção', ativo: true },
  { id: 's-qualidade', nome: 'Gestão da Qualidade', ativo: true },
];

/** `true` quando a linha satisfaz todas as igualdades simples do `where`. */
function casaCom(linha: Linha, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([campo, valor]) => linha[campo] === valor);
}

/** Projeta a linha pelo `select`, incluindo o `select` aninhado das relações. */
function projetar(linha: Linha, select: Record<string, unknown>): Linha {
  const saida: Linha = {};

  for (const [campo, pedido] of Object.entries(select)) {
    if (pedido === true) {
      saida[campo] = linha[campo];
      continue;
    }

    const aninhado = (pedido as { select?: Record<string, unknown> } | null)?.select;
    const valor = linha[campo];
    if (aninhado && valor && typeof valor === 'object') {
      saida[campo] = projetar(valor as Linha, aninhado);
    }
  }

  return saida;
}

/** Ordena por um campo de texto, na direção pedida. */
function ordenar(linhas: Linha[], orderBy: Record<string, 'asc' | 'desc'>): Linha[] {
  const [campo, direcao] = Object.entries(orderBy)[0] ?? [];
  if (!campo) return linhas;

  return [...linhas].sort((a, b) => {
    const comparacao = String(a[campo]).localeCompare(String(b[campo]), 'pt-BR');
    return direcao === 'desc' ? -comparacao : comparacao;
  });
}

/** Um `findMany` falso que honra `where`, `orderBy` e `select`. */
function consultar(linhas: readonly Linha[], argumento: unknown): Linha[] {
  const { where, orderBy, select } = (argumento ?? {}) as ArgumentoConsulta;

  let resultado = linhas.filter((linha) => casaCom(linha, where ?? {}));
  if (orderBy) resultado = ordenar(resultado, orderBy);

  // Sem `select`, o Prisma devolve a linha inteira — com `senhaHash`. É
  // exatamente o que o caso 56 precisa poder acontecer para ter o que provar.
  return select ? resultado.map((linha) => projetar(linha, select)) : [...resultado];
}

/** Primeiro argumento da primeira chamada de um mock, com guarda explícita. */
function primeiroArgumento(mock: Mock): ArgumentoConsulta {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao Prisma, e não houve nenhuma');
  }
  return (chamada[0] ?? {}) as ArgumentoConsulta;
}

/** Uma das listas do retorno, provando que ela existe e não está vazia. */
function listaDe(retorno: unknown, chave: 'candidatos' | 'setores'): Linha[] {
  const valor = (retorno as Record<string, unknown> | undefined)?.[chave];
  if (!Array.isArray(valor)) {
    throw new Error(
      `esperava a lista "${chave}" no retorno, recebido: ${JSON.stringify(retorno)}`,
    );
  }
  if (valor.length === 0) {
    throw new Error(`esperava "${chave}" com itens, e veio vazia`);
  }
  return valor as Linha[];
}

/** Os nomes de uma lista, na ordem em que ela veio. */
function nomes(linhas: readonly Linha[]): string[] {
  return linhas.map((linha) => String(linha.nome));
}

beforeEach(() => {
  vi.clearAllMocks();
  usuarioDb.findMany.mockImplementation(async (argumento: unknown) =>
    consultar(USUARIOS, argumento),
  );
  setorDb.findMany.mockImplementation(async (argumento: unknown) =>
    consultar(SETORES, argumento),
  );
});

describe('listarCandidatosDesignacao', () => {
  it('lista apenas usuários ativos como candidatos', async () => {
    const candidatos = listaDe(await listarCandidatosDesignacao(), 'candidatos');

    // T3.3: "inativos somem das seleções". Designar alguém inativado poria a
    // RNC numa fila que ninguém mais abre — `lerSessao()` devolve `null` para
    // quem foi inativado, então a pessoa nem consegue entrar para tratá-la.
    expect(nomes(candidatos)).not.toContain('Pedro Inativo');

    // E os três ativos continuam lá: qualquer perfil pode ser designado,
    // inclusive o RGQ (§11, premissa 3). Filtrar por papel aqui quebraria o
    // grupo `MINHA_TRATATIVA` do RGQ, de E5.
    expect(candidatos).toHaveLength(3);
    expect(primeiroArgumento(usuarioDb.findMany).where).toMatchObject({ ativo: true });
  });

  it('lista apenas setores ativos', async () => {
    const setores = listaDe(await listarCandidatosDesignacao(), 'setores');

    // §5.5 deixa o setor **ajustável** no modal, e a lista de ajuste é a de
    // setores ativos: vincular a RNC a um setor desativado (E3) a esconderia do
    // líder que deveria acompanhá-la.
    expect(nomes(setores)).not.toContain('Expedição');
    expect(setores).toHaveLength(3);
    expect(primeiroArgumento(setorDb.findMany).where).toMatchObject({ ativo: true });
  });

  it('não devolve dado sensível dos candidatos', async () => {
    const retorno = await listarCandidatosDesignacao();
    const candidatos = listaDe(retorno, 'candidatos');

    const select = primeiroArgumento(usuarioDb.findMany).select;
    if (!select) {
      throw new Error('esperava `select` explícito na consulta de candidatos');
    }

    // `select` explícito, nunca `include` nem consulta sem projeção: o retorno
    // atravessa a fronteira Server → Client Component (o modal é client), e o
    // payload de uma página é serializado no HTML.
    expect(Object.keys(select)).not.toContain('senhaHash');
    for (const candidato of candidatos) {
      expect(candidato.senhaHash).toBeUndefined();
    }
    expect(JSON.stringify(retorno)).not.toContain(HASH_ARMAZENADO);
  });

  it('ordena os candidatos por nome', async () => {
    const candidatos = listaDe(await listarCandidatosDesignacao(), 'candidatos');

    // A tabela falsa está fora de ordem (Maria, Ana, Carlos): o resultado
    // ordenado só pode vir do `orderBy` da consulta. Um `Select` de pessoas em
    // ordem de cadastro é inutilizável quando a empresa tem dezenas de nomes.
    expect(nomes(candidatos)).toEqual(['Ana Paula', 'Carlos Mendes', 'Maria Souza']);
    expect(primeiroArgumento(usuarioDb.findMany).orderBy).toEqual({ nome: 'asc' });
  });
});
