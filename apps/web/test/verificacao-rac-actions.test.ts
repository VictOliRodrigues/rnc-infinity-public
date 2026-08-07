import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { ErroAutorizacao, Papel, StatusRac } from '@rnc/core';
import { cancelarRac as cancelarRacDb, prisma, verificarRac as verificarRacDb } from '@rnc/db';
import { verify } from '@node-rs/argon2';
import { revalidatePath } from 'next/cache';

import { entrar } from '@/app/actions/autenticacao';
import { cancelarRac, verificarRac } from '@/app/actions/verificacao-rac';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD das server actions de verificação e cancelamento do RAC
 * (@rnc/web, app/actions/verificacao-rac) — E12.
 *
 * As **duas saídas** do ciclo do RAC pelo RGQ (§7.3 e §9), no mesmo arquivo (como
 * `encerramento.ts` no RNC): compartilham a leitura de autorização (`obterRac`),
 * as mensagens de estado e a conversão de `ErroTransicaoRac` em `ErroAutorizacao`.
 *
 * - **`verificarRac`** — RGQ, **assina** (campo 10). "Eficaz?" desdobra a ação de
 *   UI `VERIFICAR` em `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ`; o desfecho vem de
 *   `transicaoRac`, não da action. Valida ANTES de assinar (Argon2id é caro).
 * - **`cancelarRac`** — RGQ, **não assina** (§9: justificativa, não assinatura).
 *
 * Contrato herdado do RNC: **estado errado devolve `{ ok:false }`; papel errado
 * LANÇA `ErroAutorizacao`** — ancorado por TIPO. As escritas de `@rnc/db` entram
 * como `vi.fn()`; `prisma.rac.findFirst` continua real (mock central) porque é por
 * ele que `obterRac` autoriza.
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
    verificarRac: vi.fn(),
    cancelarRac: vi.fn(),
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

const verificarRacDbMock = verificarRacDb as unknown as Mock;
const cancelarRacDbMock = cancelarRacDb as unknown as Mock;
const verifyMock = verify as unknown as Mock;
const revalidatePathMock = revalidatePath as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado';
const SENHA_CORRETA = 'senha-correta';

const AGORA = new Date('2026-07-21T15:00:00Z');
const ID_RAC = 'rac-1';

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

const RGQ = usuario({
  id: 'u-rgq',
  username: 'cqualidade',
  nome: 'Carla Nunes',
  papel: Papel.RGQ,
  setorId: 's-qualidade',
});

const RESPONSAVEL = usuario({
  id: 'u-resp',
  username: 'jsilva',
  nome: 'João Silva',
  setorId: 's-producao',
});

const usuarios = new Map<string, Usuario>();

/** O RAC como `obterRac` o devolve — só o que as actions leem para autorizar. */
type RacNoBanco = {
  id: string;
  numero: string;
  status: StatusRac;
  responsavelProcessoId: string | null;
};

function comRac(dados: Partial<RacNoBanco> = {}): RacNoBanco {
  const rac: RacNoBanco = {
    id: ID_RAC,
    numero: 'RAC 0007/2026',
    status: StatusRac.AGUARDANDO_VERIFICACAO,
    responsavelProcessoId: RESPONSAVEL.id,
    ...dados,
  };
  racDb.findFirst.mockResolvedValue(rac);
  return rac;
}

function entradaVerificacao(extra: Record<string, unknown> = {}) {
  return {
    racId: ID_RAC,
    implementado: true,
    eficaz: true,
    observacoes: 'Sem reincidência na reinspeção.',
    senha: SENHA_CORRETA,
    ...extra,
  };
}

function entradaCancelamento(extra: Record<string, unknown> = {}) {
  return {
    racId: ID_RAC,
    justificativa: 'Aberto em duplicidade do RAC 0012/2026.',
    ...extra,
  };
}

function semear(): void {
  usuarios.clear();
  for (const pessoa of [RGQ, RESPONSAVEL]) usuarios.set(pessoa.id, pessoa);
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

  verificarRacDbMock.mockResolvedValue(true);
  cancelarRacDbMock.mockResolvedValue(true);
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

function mensagemDeFalha(resultado: unknown): string {
  const valor = resultado as { ok?: unknown; mensagem?: unknown };
  if (valor.ok !== false) {
    throw new Error(`esperava { ok: false }, recebido: ${JSON.stringify(resultado)}`);
  }
  if (typeof valor.mensagem !== 'string' || valor.mensagem.trim() === '') {
    throw new Error(`esperava mensagem não vazia, recebido: ${JSON.stringify(resultado)}`);
  }
  return valor.mensagem;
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

describe('verificarRac — RGQ verifica e encerra', () => {
  it('eficaz → encerra eficaz, assinado', async () => {
    await autenticarComo(RGQ);
    comRac({ status: StatusRac.AGUARDANDO_VERIFICACAO });

    sucessoDe(await verificarRac(entradaVerificacao({ eficaz: true })));

    // A senha foi verificada (mesmo `confirmarAssinatura` do RNC), na ordem certa.
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, SENHA_CORRETA);

    const dados = primeiroArgumento<Record<string, unknown>>(verificarRacDbMock);
    // "Eficaz?" desdobra a ação: o desfecho vem de `transicaoRac`, não da action.
    expect(dados.statusDestino).toBe(StatusRac.ENCERRADO_EFICAZ);
    expect(dados.rgqId).toBe(RGQ.id);
    expect(dados.implementado).toBe(true);
    expect(dados.eficaz).toBe(true);
    // A carga é campo a campo — a senha não escorrega para a camada de dados.
    expect(dados.senha).toBeUndefined();
    expect(JSON.stringify(dados)).not.toContain(SENHA_CORRETA);
    // A trilha da verificação (E12).
    expect((dados.auditoria as { acao?: string }).acao).toBe('RAC_VERIFICADO');

    expect(revalidatePathMock).toHaveBeenCalledWith('/rac');
    expect(revalidatePathMock).toHaveBeenCalledWith(`/rac/${ID_RAC}`);
  });

  it('ineficaz → encerra ineficaz (o outro ramo do desdobramento)', async () => {
    await autenticarComo(RGQ);
    comRac({ status: StatusRac.AGUARDANDO_VERIFICACAO });

    sucessoDe(await verificarRac(entradaVerificacao({ eficaz: false })));

    const dados = primeiroArgumento<Record<string, unknown>>(verificarRacDbMock);
    expect(dados.statusDestino).toBe(StatusRac.ENCERRADO_INEFICAZ);
    expect(dados.eficaz).toBe(false);
  });

  it('não-RGQ lança ErroAutorizacao, antes de assinar', async () => {
    await autenticarComo(RESPONSAVEL);
    comRac({ status: StatusRac.AGUARDANDO_VERIFICACAO });

    await expect(verificarRac(entradaVerificacao())).rejects.toThrow(ErroAutorizacao);
    // Recusa por papel não gasta Argon2id nem escreve nada.
    expect(verifyMock).not.toHaveBeenCalled();
    expect(verificarRacDbMock).not.toHaveBeenCalled();
  });

  it('estado errado devolve { ok:false } e não assina', async () => {
    await autenticarComo(RGQ);
    comRac({ status: StatusRac.EM_TRATAMENTO });
    verifyMock.mockResolvedValue(true);

    const resultado = await verificarRac(entradaVerificacao());

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(verificarRacDbMock).not.toHaveBeenCalled();
    expect(verifyMock).not.toHaveBeenCalled();
  });
});

describe('cancelarRac — RGQ cancela com justificativa, sem senha', () => {
  it('cancela e não pede senha', async () => {
    await autenticarComo(RGQ);
    comRac({ status: StatusRac.EM_TRATAMENTO });

    sucessoDe(await cancelarRac(entradaCancelamento()));

    // Cancelar não é assinatura (§9): nenhum Argon2id.
    expect(verifyMock).not.toHaveBeenCalled();

    const dados = primeiroArgumento<Record<string, unknown>>(cancelarRacDbMock);
    expect(dados.canceladoPorId).toBe(RGQ.id);
    expect(dados.justificativaCancelamento).toBe('Aberto em duplicidade do RAC 0012/2026.');
    expect((dados.auditoria as { acao?: string }).acao).toBe('RAC_CANCELADO');

    expect(revalidatePathMock).toHaveBeenCalledWith('/rac');
  });

  it('não-RGQ lança ErroAutorizacao', async () => {
    await autenticarComo(RESPONSAVEL);
    comRac({ status: StatusRac.EM_TRATAMENTO });

    await expect(cancelarRac(entradaCancelamento())).rejects.toThrow(ErroAutorizacao);
    expect(cancelarRacDbMock).not.toHaveBeenCalled();
  });

  it('RAC já encerrado devolve { ok:false }', async () => {
    await autenticarComo(RGQ);
    comRac({ status: StatusRac.ENCERRADO_EFICAZ });

    const resultado = await cancelarRac(entradaCancelamento());

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(cancelarRacDbMock).not.toHaveBeenCalled();
  });
});

describe('espinha das actions de verificação/cancelamento', () => {
  it('sem sessão, lança', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    await expect(verificarRac(entradaVerificacao())).rejects.toThrow(ErroNaoAutenticado);
    await expect(cancelarRac(entradaCancelamento())).rejects.toThrow(ErroNaoAutenticado);
  });
});
