import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { Papel } from '@rnc/core';
import { prisma } from '@rnc/db';
import { verify } from '@node-rs/argon2';

import { entrar } from '@/app/actions/autenticacao';
import { confirmarAssinatura } from '@/lib/assinatura';
import { limparTudo } from '@/lib/rate-limit';
import { criarSessao, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD da confirmação de assinatura eletrônica (@rnc/web,
 * lib/assinatura). É o mecanismo que E4 (T4.3), E6 (T6.4) e E7 (T7.2) vão
 * reutilizar em todo envio de formulário do FOR 004 — se ele ceder, o carimbo
 * "Assinado eletronicamente por…" deixa de significar alguma coisa.
 *
 * Contrato exercitado: `confirmarAssinatura(senha): Promise<Carimbo>`. Como o
 * retorno é o próprio carimbo (não uma união `{ ok }`), toda recusa é uma
 * rejeição da promessa — é assim que os casos de erro são asseridos aqui.
 * A ordem obrigatória é sessão → rate limit → Argon2id → carimbo: sem sessão
 * ou bloqueado, a senha nem chega a ser verificada.
 *
 * Escopo §4: o mesmo bloqueio do login (5 erros em 15 minutos) vale para o
 * modal de assinatura. Mas as chaves são separadas (`login:<username>` e
 * `assinatura:<usuarioId>`): errar o login não pode travar a assinatura de
 * quem já está dentro do sistema, e vice-versa.
 *
 * Mocks: banco pelo `createPrismaMock()` central, Argon2 (`verify`) e
 * `next/headers` com um armazém de cookies em memória. Determinismo: nenhuma
 * asserção compara com o relógio — `assinadoEm` é conferido por tipo, já que
 * o instante é lido na borda de I/O (a produção passa `new Date()` ao core).
 */

const { armazemCookies } = vi.hoisted(() => {
  // Roda antes dos imports: `lib/sessao-token` lê `SESSION_SECRET` no topo do
  // módulo e o Vitest não carrega o `.env` do monorepo.
  process.env.SESSION_SECRET = 'segredo-de-sessao-para-teste-0001';
  process.env.SESSION_COOKIE_SECURE = 'false';

  type RegistroCookie = {
    name: string;
    value: string;
    opcoes: Record<string, unknown>;
  };

  const mapa = new Map<string, RegistroCookie>();

  const armazem = {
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
    /** Só para o teste: zera o armazém entre casos. */
    zerar(): void {
      mapa.clear();
    },
  };

  return { armazemCookies: armazem };
});

vi.mock('next/headers', () => ({
  cookies: async () => armazemCookies,
}));

vi.mock('@node-rs/argon2', () => ({
  hash: vi.fn(),
  verify: vi.fn(),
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
  create: Mock;
  update: Mock;
  count: Mock;
};

const usuarioDb = prisma.usuario as unknown as DelegateMock;
const verifyMock = verify as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado-do-jsilva';

const JSILVA = {
  id: 'u-jsilva',
  username: 'jsilva',
  nome: 'João da Silva',
  papel: Papel.COMUM,
  setorId: 's-producao' as string | null,
  senhaHash: HASH_ARMAZENADO,
  ativo: true,
  precisaTrocarSenha: false,
  ultimoLoginEm: null as Date | null,
};

type Usuario = typeof JSILVA;

/** Faz o banco devolver este usuário em qualquer leitura. */
function comUsuario(dados: Partial<Usuario> = {}): Usuario {
  const usuario: Usuario = { ...JSILVA, ...dados };
  usuarioDb.findUnique.mockResolvedValue(usuario);
  usuarioDb.findFirst.mockResolvedValue(usuario);
  usuarioDb.update.mockResolvedValue(usuario);
  return usuario;
}

/** Coloca o usuário logado, gravando o cookie de sessão de verdade. */
async function comSessaoDe(dados: Partial<Usuario> = {}): Promise<Usuario> {
  const usuario = comUsuario(dados);
  await criarSessao(usuario.id);
  expect(armazemCookies.get(NOME_COOKIE_SESSAO)?.value ?? '').not.toBe('');
  return usuario;
}

beforeEach(() => {
  vi.clearAllMocks();
  limparTudo();
  armazemCookies.zerar();
});

describe('confirmarAssinatura', () => {
  it('confirma a assinatura com a senha correta e devolve o carimbo', async () => {
    const usuario = await comSessaoDe();
    verifyMock.mockResolvedValue(true);

    const carimbo = await confirmarAssinatura('senha-correta');

    expect(carimbo.usuarioId).toBe(usuario.id);
    expect(carimbo.username).toBe('jsilva');
    expect(carimbo.nome).toBe('João da Silva');
    expect(carimbo.assinadoEm).toBeInstanceOf(Date);
    // O carimbo é exatamente estes quatro campos — nada além. Os dois lados
    // são ordenados: `toEqual` em array é sensível à ordem e 'username' vem
    // antes de 'usuarioId' na ordenação lexicográfica ('e' < 'u').
    expect(Object.keys(carimbo).sort()).toEqual(
      ['assinadoEm', 'nome', 'usuarioId', 'username'].sort(),
    );
    // Passou de fato pela verificação Argon2id — e do hash DESTE usuário,
    // na ordem correta do @node-rs/argon2: verify(hash, senha). Sem ancorar os
    // argumentos, uma implementação que invertesse os dois (erro clássico do
    // pacote, que em produção rejeitaria toda senha correta) passaria aqui.
    expect(verifyMock).toHaveBeenCalledTimes(1);
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, 'senha-correta');
  });

  it('recusa a assinatura com senha incorreta', async () => {
    await comSessaoDe();
    verifyMock.mockResolvedValue(false);

    let carimbo: unknown = 'nenhum-carimbo-produzido';

    await expect(
      confirmarAssinatura('errada').then((valor) => {
        carimbo = valor;
      }),
    ).rejects.toThrow();

    // Senha errada não pode gerar carimbo nenhum.
    expect(carimbo).toBe('nenhum-carimbo-produzido');
    expect(verifyMock).toHaveBeenCalledTimes(1);
  });

  it('recusa a assinatura sem sessão ativa', async () => {
    comUsuario();
    verifyMock.mockResolvedValue(true);

    // Sem cookie: o `beforeEach` zerou o armazém e ninguém entrou.
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    await expect(confirmarAssinatura('senha-correta')).rejects.toThrow();

    // A sessão é conferida ANTES da senha: nada de assinar em nome de outro.
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('bloqueia a assinatura após cinco erros em quinze minutos', async () => {
    await comSessaoDe();
    verifyMock.mockResolvedValue(false);

    for (let tentativa = 0; tentativa < 5; tentativa += 1) {
      await expect(confirmarAssinatura('errada')).rejects.toThrow();
    }

    // As cinco primeiras chegaram até a verificação da senha.
    expect(verifyMock).toHaveBeenCalledTimes(5);

    verifyMock.mockClear();
    await expect(confirmarAssinatura('errada')).rejects.toThrow();

    // A 6ª é cortada pelo bloqueio, antes do Argon2 (escopo §4).
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('o bloqueio do login e o da assinatura não se misturam', async () => {
    const usuario = comUsuario();
    verifyMock.mockResolvedValue(false);

    // Cinco erros de login na conta de jsilva (chave `login:jsilva`).
    for (let tentativa = 0; tentativa < 5; tentativa += 1) {
      const falha = await entrar({ username: 'jsilva', senha: 'errada' });
      expect(falha).toMatchObject({ ok: false });
    }

    // Prova de que a chave de login está mesmo travada: a 6ª nem verifica.
    verifyMock.mockClear();
    const bloqueada = await entrar({ username: 'jsilva', senha: 'errada' });
    expect(bloqueada).toMatchObject({ ok: false });
    expect(verifyMock).not.toHaveBeenCalled();

    // O mesmo usuário, já dentro do sistema, assina normalmente: a chave
    // `assinatura:<usuarioId>` está limpa.
    await criarSessao(usuario.id);
    verifyMock.mockClear();
    verifyMock.mockResolvedValue(true);

    const carimbo = await confirmarAssinatura('senha-correta');

    expect(carimbo.usuarioId).toBe(usuario.id);
    expect(carimbo.username).toBe('jsilva');
    expect(verifyMock).toHaveBeenCalledTimes(1);
  });

  it('nunca devolve o hash da senha no carimbo', async () => {
    await comSessaoDe();
    verifyMock.mockResolvedValue(true);

    const carimbo = await confirmarAssinatura('senha-correta');

    expect(carimbo).not.toHaveProperty('senhaHash');
    expect(JSON.stringify(carimbo)).not.toContain(HASH_ARMAZENADO);
    expect(JSON.stringify(carimbo)).not.toContain('argon2');
  });
});
