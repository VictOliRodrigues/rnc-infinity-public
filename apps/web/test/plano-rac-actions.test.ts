import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { ErroAutorizacao, Papel, StatusRac } from '@rnc/core';
import { concluirAcaoRac as concluirAcaoRacDb, prisma } from '@rnc/db';
import { verify } from '@node-rs/argon2';
import { revalidatePath } from 'next/cache';

import { entrar } from '@/app/actions/autenticacao';
import { concluirAcaoRac } from '@/app/actions/plano-rac';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD da server action de conclusão de ação do plano (@rnc/web,
 * app/actions/plano-rac) — E12.
 *
 * §7.4: o responsável de uma linha do plano marca a **própria** ação como
 * concluída — sem assinatura (é o mesmo naipe da designação: ato do dia a dia).
 * A autorização é `podeExecutarRac(CONCLUIR_ACAO, …)`, que olha `ehResponsavelAcao`
 * (é responsável por ≥1 ação em aberto no RAC); a guarda **fina** — a linha exata,
 * não concluída, RAC ainda em tratamento — fica no `where` do `@rnc/db`.
 *
 * `CONCLUIR_ACAO` não é transição: a action usa `podeExecutarRac` direto (como
 * `CORRIGIR` no RNC), e **quem não é responsável de nenhuma ação LANÇA**
 * `ErroAutorizacao`.
 */

const { armazemCookies, cabecalhos } = vi.hoisted(() => {
  process.env.SESSION_SECRET = 'segredo-de-sessao-para-teste-0001';
  process.env.SESSION_COOKIE_SECURE = 'false';

  type RegistroCookie = { name: string; value: string; opcoes: Record<string, unknown> };
  const mapa = new Map<string, RegistroCookie>();
  const mapaCabecalhos = new Map<string, string>();

  return {
    cabecalhos: {
      get(nome: string): string | null {
        return mapaCabecalhos.get(nome.toLowerCase()) ?? null;
      },
      definir(nome: string, valor: string): void {
        mapaCabecalhos.set(nome.toLowerCase(), valor);
      },
      zerar(): void {
        mapaCabecalhos.clear();
      },
    },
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
  headers: async () => cabecalhos,
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@node-rs/argon2', () => ({
  hash: vi.fn(),
  verify: vi.fn(),
}));

vi.mock('@rnc/db', async () => {
  const { createPrismaMock } = await import('@rnc/db/test/prisma-mock');
  return {
    prisma: createPrismaMock(),
    concluirAcaoRac: vi.fn(),
  };
});

type DelegateMock = {
  findUnique: Mock;
  findFirst: Mock;
  findMany: Mock;
  create: Mock;
  update: Mock;
  updateMany: Mock;
  count: Mock;
};

const usuarioDb = prisma.usuario as unknown as DelegateMock;
const racDb = prisma.rac as unknown as DelegateMock;

const concluirAcaoRacDbMock = concluirAcaoRacDb as unknown as Mock;
const verifyMock = verify as unknown as Mock;
const revalidatePathMock = revalidatePath as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado';
const SENHA_CORRETA = 'senha-correta';
const AGORA = new Date('2026-07-21T15:00:00Z');
const ID_RAC = 'rac-1';
const ID_ACAO = 'ra-1';

type Usuario = {
  id: string;
  username: string;
  nome: string;
  papel: Papel;
  setorId: string;
  senhaHash: string;
  ativo: boolean;
  precisaTrocarSenha: boolean;
  ultimoLoginEm: Date | null;
};

function usuario(dados: Partial<Usuario> & Pick<Usuario, 'id' | 'username'>): Usuario {
  return {
    nome: 'Fulano de Tal',
    papel: Papel.COMUM,
    setorId: 's-producao',
    senhaHash: HASH_ARMAZENADO,
    ativo: true,
    precisaTrocarSenha: false,
    ultimoLoginEm: null,
    ...dados,
  };
}

/** O responsável da ação `ra-1` — o único que pode marcá-la concluída. */
const DONO_ACAO = usuario({ id: 'u-op', username: 'aoperador', nome: 'André Operador' });
/** Enxerga o RAC, mas não é responsável de nenhuma ação em aberto. */
const OUTRO = usuario({ id: 'u-outro', username: 'poliveira', nome: 'Paula Oliveira' });

const usuarios = new Map<string, Usuario>();

/** O RAC como `obterRac` o devolve, com o plano de ação (E12 estende a seleção). */
type AcaoNoBanco = { id: string; responsavelId: string; concluida: boolean };
type RacNoBanco = {
  id: string;
  numero: string;
  status: StatusRac;
  responsavelProcessoId: string | null;
  acoes: AcaoNoBanco[];
};

function comRac(dados: Partial<RacNoBanco> = {}): RacNoBanco {
  const rac: RacNoBanco = {
    id: ID_RAC,
    numero: 'RAC 0007/2026',
    status: StatusRac.EM_TRATAMENTO,
    responsavelProcessoId: 'u-resp',
    acoes: [{ id: ID_ACAO, responsavelId: DONO_ACAO.id, concluida: false }],
    ...dados,
  };
  racDb.findFirst.mockResolvedValue(rac);
  return rac;
}

function entrada(extra: Record<string, unknown> = {}) {
  return { racId: ID_RAC, racAcaoId: ID_ACAO, ...extra };
}

function semear(): void {
  usuarios.clear();
  for (const pessoa of [DONO_ACAO, OUTRO]) usuarios.set(pessoa.id, pessoa);
}

function ligarBanco(): void {
  const buscarUsuario = async (argumento: unknown) => {
    const where =
      (argumento as { where?: { id?: unknown; username?: unknown } } | undefined)?.where ?? {};
    if (typeof where.id === 'string') return usuarios.get(where.id) ?? null;
    if (typeof where.username === 'string') {
      const alvo = where.username;
      return [...usuarios.values()].find((pessoa) => pessoa.username === alvo) ?? null;
    }
    return null;
  };

  usuarioDb.findUnique.mockImplementation(buscarUsuario);
  usuarioDb.findFirst.mockImplementation(buscarUsuario);
  usuarioDb.update.mockImplementation(async () => null);

  racDb.findFirst.mockResolvedValue(null);
  concluirAcaoRacDbMock.mockResolvedValue(true);
}

function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

function sucessoDe(resultado: unknown): void {
  const valor = resultado as { ok?: unknown };
  if (valor.ok !== true) {
    throw new Error(`esperava { ok: true }, recebido: ${JSON.stringify(resultado)}`);
  }
}

async function autenticarComo(pessoa: Usuario): Promise<Usuario> {
  verifyMock.mockResolvedValue(true);
  const resultado = await entrar({ username: pessoa.username, senha: SENHA_CORRETA });
  expect(resultado).toMatchObject({ ok: true });
  vi.clearAllMocks();
  ligarBanco();
  return pessoa;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  limparTudo();
  armazemCookies.zerar();
  cabecalhos.zerar();
  cabecalhos.definir('x-forwarded-for', '10.0.0.7');
  semear();
  ligarBanco();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('concluirAcaoRac — o responsável marca a própria ação', () => {
  it('marca a ação, sem assinatura, com o carimbo da sessão', async () => {
    await autenticarComo(DONO_ACAO);
    comRac({ status: StatusRac.EM_TRATAMENTO });

    sucessoDe(await concluirAcaoRac(entrada()));

    // Não assina (§7.4): nenhum Argon2id.
    expect(verifyMock).not.toHaveBeenCalled();

    const dados = primeiroArgumento<Record<string, unknown>>(concluirAcaoRacDbMock);
    expect(dados.racId).toBe(ID_RAC);
    expect(dados.racAcaoId).toBe(ID_ACAO);
    // Quem concluiu vem da SESSÃO — a guarda fina do `where` casa o `responsavelId`.
    expect(dados.responsavelId).toBe(DONO_ACAO.id);
    expect(dados.concluidaPorId).toBe(DONO_ACAO.id);
    expect(dados.concluidaEm).toBeInstanceOf(Date);
    expect((dados.auditoria as { acao?: string }).acao).toBe('RAC_ACAO_CONCLUIDA');

    expect(revalidatePathMock).toHaveBeenCalledWith(`/rac/${ID_RAC}`);
  });

  it('quem não é responsável de nenhuma ação em aberto lança ErroAutorizacao', async () => {
    await autenticarComo(OUTRO);
    // O RAC existe e é visível, mas nenhuma ação em aberto é de OUTRO.
    comRac({ status: StatusRac.EM_TRATAMENTO });

    await expect(concluirAcaoRac(entrada())).rejects.toThrow(ErroAutorizacao);
    expect(concluirAcaoRacDbMock).not.toHaveBeenCalled();
  });

  it('RAC fora de EM_TRATAMENTO devolve { ok:false }', async () => {
    await autenticarComo(DONO_ACAO);
    comRac({ status: StatusRac.AGUARDANDO_VERIFICACAO });

    const resultado = await concluirAcaoRac(entrada());
    expect((resultado as { ok?: unknown }).ok).toBe(false);
    expect(concluirAcaoRacDbMock).not.toHaveBeenCalled();
  });
});

describe('espinha da action de plano', () => {
  it('sem sessão, lança', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    await expect(concluirAcaoRac(entrada())).rejects.toThrow(ErroNaoAutenticado);
  });
});
