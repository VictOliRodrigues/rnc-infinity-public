import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { AcaoAuditoria, Papel } from '@rnc/core';
import { prisma } from '@rnc/db';
import { hash, verify } from '@node-rs/argon2';

import { entrar, sair, trocarSenha } from '@/app/actions/autenticacao';
import { HASH_DUMMY } from '@/app/actions/autenticacao.constants';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD das server actions de autenticação (@rnc/web,
 * app/actions/autenticacao): `entrar`, `sair` e `trocarSenha`.
 *
 * O que está sob teste é a espinha da action, não o Prisma nem o Argon2:
 * validar → rate limit → buscar usuário → verificar credencial → conferir
 * `ativo` → gravar sessão → decidir o destino. Por isso o banco vem do mock
 * central `createPrismaMock()` (@rnc/db/test/prisma-mock), o Argon2 vem
 * mockado (`hash`/`verify`) e `next/headers` devolve um armazém de cookies
 * falso em memória — assim dá para asserir que o cookie foi gravado com
 * `httpOnly` e que o logout o removeu.
 *
 * Invariantes de segurança cobertas aqui:
 * - a mensagem de falha é a MESMA para usuário inexistente e senha errada
 *   (senão dá para enumerar contas);
 * - usuário inativo não entra, mesmo com a senha certa;
 * - 5 erros em 15 minutos bloqueiam, e a 6ª tentativa nem chega no Argon2;
 * - o retorno da action nunca carrega `senhaHash`.
 *
 * Determinismo: nenhuma asserção compara com o relógio. Onde a produção lê
 * `new Date()` (ex.: `ultimoLoginEm`), o teste assere o tipo e o alvo do
 * update, não o instante. O rate limit é um `Map` de módulo, então
 * `limparTudo()` roda no `beforeEach` — sem isso os casos 6 e 7 contaminam
 * todos os demais.
 */

const {
  armazemCookies,
  cabecalhos,
} = vi.hoisted(() => {
  // Roda antes dos imports: `lib/sessao-token` cria o assinador a partir de
  // `SESSION_SECRET` no topo do módulo e o Vitest não carrega o `.env`.
  process.env.SESSION_SECRET = 'segredo-de-sessao-para-teste-0001';
  process.env.SESSION_COOKIE_SECURE = 'false';

  type RegistroCookie = {
    name: string;
    value: string;
    opcoes: Record<string, unknown>;
  };

  const mapa = new Map<string, RegistroCookie>();
  const mapaCabecalhos = new Map<string, string>();

  /** Cabeçalhos falsos — o log de auditoria (T8.1) lê o IP da requisição. */
  const cabecalhosFalsos = {
    get(nome: string): string | null {
      return mapaCabecalhos.get(nome.toLowerCase()) ?? null;
    },
    definir(nome: string, valor: string): void {
      mapaCabecalhos.set(nome.toLowerCase(), valor);
    },
    zerar(): void {
      mapaCabecalhos.clear();
    },
  };

  /** Armazém de cookies falso, com as duas assinaturas de `set` do Next. */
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

  return { armazemCookies: armazem, cabecalhos: cabecalhosFalsos };
});

vi.mock('next/headers', () => ({
  cookies: async () => armazemCookies,
  headers: async () => cabecalhos,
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
const logDb = prisma.logAuditoria as unknown as DelegateMock;
const hashMock = hash as unknown as Mock;
const verifyMock = verify as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado-do-admin';

const ADMIN = {
  id: 'u-admin',
  username: 'admin',
  nome: 'Administrador do Sistema',
  papel: Papel.RGQ,
  setorId: null as string | null,
  senhaHash: HASH_ARMAZENADO,
  ativo: true,
  precisaTrocarSenha: false,
  ultimoLoginEm: null as Date | null,
};

type Usuario = typeof ADMIN;

/** Faz o banco devolver este usuário em qualquer leitura. */
function comUsuario(dados: Partial<Usuario> = {}): Usuario {
  const usuario: Usuario = { ...ADMIN, ...dados };
  usuarioDb.findUnique.mockResolvedValue(usuario);
  usuarioDb.findFirst.mockResolvedValue(usuario);
  usuarioDb.update.mockResolvedValue(usuario);
  return usuario;
}

/** Faz o banco não encontrar ninguém. */
function semUsuario(): void {
  usuarioDb.findUnique.mockResolvedValue(null);
  usuarioDb.findFirst.mockResolvedValue(null);
}

/**
 * Primeiro argumento da primeira chamada de um mock, com guarda explícita.
 * (O `tsconfig` do monorepo liga `noUncheckedIndexedAccess`, então indexar
 * `mock.calls[0]` direto não compila — e a guarda ainda dá uma mensagem útil
 * quando a chamada esperada simplesmente não aconteceu.)
 */
function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

/**
 * Extrai a mensagem de uma falha, provando de quebra que o retorno é
 * `{ ok: false }` com mensagem não vazia.
 */
function mensagemDeFalha(resultado: unknown): string {
  const valor = resultado as { ok?: unknown; mensagem?: unknown };
  if (valor.ok !== false) {
    throw new Error(`esperava { ok: false }, recebido: ${JSON.stringify(resultado)}`);
  }
  if (typeof valor.mensagem !== 'string' || valor.mensagem.trim() === '') {
    throw new Error(`esperava mensagem de falha não vazia, recebido: ${JSON.stringify(resultado)}`);
  }
  return valor.mensagem;
}

/**
 * Autentica de verdade (grava o cookie de sessão pela própria action) e
 * devolve o usuário logado. Os mocks são limpos no fim para que cada teste
 * assere só as chamadas que ele mesmo provocou — `clearAllMocks` zera o
 * histórico, mas preserva as implementações configuradas.
 */
async function autenticarComo(dados: Partial<Usuario> = {}): Promise<Usuario> {
  const usuario = comUsuario(dados);
  verifyMock.mockResolvedValue(true);

  const resultado = await entrar({ username: usuario.username, senha: 'senha-correta' });
  expect(resultado).toMatchObject({ ok: true });

  vi.clearAllMocks();
  return usuario;
}

beforeEach(() => {
  vi.clearAllMocks();
  limparTudo();
  armazemCookies.zerar();
  cabecalhos.zerar();
  cabecalhos.definir('x-forwarded-for', '10.0.0.7');
});

describe('entrar', () => {
  it('autentica usuário ativo com a senha correta', async () => {
    comUsuario();
    verifyMock.mockResolvedValue(true);

    const resultado = await entrar({ username: 'admin', senha: 'correta' });

    expect(resultado).toMatchObject({ ok: true, destino: '/' });

    const cookie = armazemCookies.get(NOME_COOKIE_SESSAO);
    expect(cookie?.value ?? '').not.toBe('');
    // Cookie de sessão inacessível ao JavaScript da página (escopo §8).
    expect(cookie?.opcoes.httpOnly).toBe(true);

    // Ancorar os ARGUMENTOS do Argon2, não só a contagem: a ordem correta do
    // @node-rs/argon2 é `verify(hash, senha)`. Invertê-la é o erro clássico do
    // pacote e, em produção, rejeitaria toda senha correta — mas passaria em
    // qualquer asserção que só contasse chamadas, porque o mock devolve `true`
    // para qualquer entrada.
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, 'correta');
  });

  it('grava o último login ao autenticar', async () => {
    const usuario = comUsuario();
    verifyMock.mockResolvedValue(true);

    await entrar({ username: 'admin', senha: 'correta' });

    expect(usuarioDb.update).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{
      where: unknown;
      data: { ultimoLoginEm?: unknown };
    }>(usuarioDb.update);

    expect(argumento.where).toEqual({ id: usuario.id });
    expect(argumento.data.ultimoLoginEm).toBeInstanceOf(Date);
  });

  it('recusa senha incorreta com mensagem genérica', async () => {
    comUsuario();
    verifyMock.mockResolvedValue(false);

    const resultado = await entrar({ username: 'admin', senha: 'errada' });
    const mensagem = mensagemDeFalha(resultado);

    // A mensagem não pode devolver ao atacante o que ele digitou nem apontar
    // o campo que falhou.
    expect(mensagem).not.toContain('admin');
    expect(mensagem).not.toContain('errada');

    // Nenhuma sessão foi aberta.
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
    expect(armazemCookies.getAll()).toEqual([]);
  });

  it('recusa usuário inexistente com a mesma mensagem genérica', async () => {
    // Cenário A — usuário que não existe.
    semUsuario();
    verifyMock.mockResolvedValue(false);
    const mensagemInexistente = mensagemDeFalha(
      await entrar({ username: 'fantasma', senha: 'qualquer' }),
    );

    // Cenário B — usuário existe, senha errada.
    comUsuario();
    verifyMock.mockResolvedValue(false);
    const mensagemSenhaErrada = mensagemDeFalha(
      await entrar({ username: 'admin', senha: 'errada' }),
    );

    // Byte a byte a mesma string: é isso que impede enumerar contas.
    expect(mensagemInexistente).toBe(mensagemSenhaErrada);
    expect(mensagemInexistente).not.toContain('fantasma');
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
  });

  it('recusa usuário inativo mesmo com a senha correta', async () => {
    comUsuario({ ativo: false });
    verifyMock.mockResolvedValue(true);

    const resultado = await entrar({ username: 'admin', senha: 'correta' });
    const mensagem = mensagemDeFalha(resultado);

    expect(mensagem).not.toContain('inativo');
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
    expect(usuarioDb.update).not.toHaveBeenCalled();

    // Conta desativada precisa ser indistinguível de conta inexistente: uma
    // mensagem específica ("Conta desativada") passaria no `not.toContain`
    // acima e ainda assim permitiria enumerar quem tem conta no sistema.
    semUsuario();
    const mensagemInexistente = mensagemDeFalha(
      await entrar({ username: 'fantasma', senha: 'qualquer' }),
    );
    expect(mensagem).toBe(mensagemInexistente);
  });

  it('bloqueia o login após cinco tentativas erradas em quinze minutos', async () => {
    comUsuario();
    verifyMock.mockResolvedValue(false);

    const mensagens: string[] = [];
    for (let tentativa = 0; tentativa < 5; tentativa += 1) {
      mensagens.push(mensagemDeFalha(await entrar({ username: 'admin', senha: 'errada' })));
    }

    // As cinco primeiras chegaram até a verificação da senha.
    expect(verifyMock).toHaveBeenCalledTimes(5);

    verifyMock.mockClear();
    const sexta = await entrar({ username: 'admin', senha: 'errada' });
    const mensagemBloqueio = mensagemDeFalha(sexta);

    // A 6ª nem chega no Argon2: o bloqueio corta antes (T2.4).
    expect(verifyMock).not.toHaveBeenCalled();
    // E avisa o bloqueio, com a hora de liberação — não repete o genérico.
    expect(mensagemBloqueio).not.toBe(mensagens[4]);
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
  });

  it('login bem-sucedido zera o contador de tentativas', async () => {
    comUsuario();

    verifyMock.mockResolvedValue(false);
    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
      mensagemDeFalha(await entrar({ username: 'admin', senha: 'errada' }));
    }

    verifyMock.mockResolvedValue(true);
    expect(await entrar({ username: 'admin', senha: 'correta' })).toMatchObject({ ok: true });

    verifyMock.mockClear();
    verifyMock.mockResolvedValue(false);
    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
      mensagemDeFalha(await entrar({ username: 'admin', senha: 'errada' }));
    }

    // Sem o reset, a 6ª falha acumulada seria barrada antes do Argon2 e o
    // contador ficaria em 2. Com o reset, as três passam pela verificação.
    expect(verifyMock).toHaveBeenCalledTimes(3);
  });

  it('direciona para a troca quando a senha é temporária', async () => {
    comUsuario({ precisaTrocarSenha: true });
    verifyMock.mockResolvedValue(true);

    const resultado = await entrar({ username: 'admin', senha: 'correta' });

    expect(resultado).toMatchObject({ ok: true, destino: '/trocar-senha' });
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)?.value ?? '').not.toBe('');
  });

  it('nunca devolve o hash da senha no retorno da action', async () => {
    comUsuario();
    verifyMock.mockResolvedValue(true);

    const resultado = await entrar({ username: 'admin', senha: 'correta' });

    expect(resultado).not.toHaveProperty('senhaHash');
    expect(JSON.stringify(resultado)).not.toContain(HASH_ARMAZENADO);
    expect(JSON.stringify(resultado)).not.toContain('argon2');
  });
});

describe('sair', () => {
  it('logout apaga o cookie de sessão', async () => {
    await autenticarComo();

    const antes = armazemCookies.get(NOME_COOKIE_SESSAO);
    expect(antes?.value ?? '').not.toBe('');

    // `sair()` só encerra a sessão e resolve — a navegação é do chamador.
    await sair();

    const depois = armazemCookies.get(NOME_COOKIE_SESSAO);
    // Vale tanto remover o cookie quanto sobrescrevê-lo com valor vazio.
    expect(depois?.value ?? '').toBe('');
  });
});

describe('trocarSenha', () => {
  it('troca de senha exige a senha atual correta', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(false);
    hashMock.mockResolvedValue('$argon2id$v=19$hash-novo');

    const resultado = await trocarSenha({
      senhaAtual: 'errada12',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026Forte',
    });

    expect(resultado).toMatchObject({ ok: false });
    expect(mensagemDeFalha(resultado).trim()).not.toBe('');
    expect(usuarioDb.update).not.toHaveBeenCalled();
    expect(hashMock).not.toHaveBeenCalled();
  });

  it('troca de senha grava o novo hash e desliga a troca obrigatória', async () => {
    const usuario = await autenticarComo({ precisaTrocarSenha: true });
    verifyMock.mockResolvedValue(true);
    hashMock.mockResolvedValue('$argon2id$v=19$hash-novo');

    const resultado = await trocarSenha({
      senhaAtual: 'antiga123',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026Forte',
    });

    expect(resultado).toMatchObject({ ok: true });
    expect(usuarioDb.update).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{
      where: unknown;
      data: { senhaHash?: unknown; precisaTrocarSenha?: unknown };
    }>(usuarioDb.update);

    expect(argumento.where).toEqual({ id: usuario.id });
    expect(argumento.data.senhaHash).toBe('$argon2id$v=19$hash-novo');
    expect(argumento.data.precisaTrocarSenha).toBe(false);

    // O hash gravado precisa ser o da NOVA senha. Sem ancorar o argumento,
    // uma implementação que chamasse `gerarHash(senhaAtual)` gravaria o hash
    // da senha antiga e ainda passaria, porque o mock devolve o mesmo valor
    // fixo para qualquer entrada.
    expect(hashMock).toHaveBeenCalledTimes(1);
    expect(primeiroArgumento<string>(hashMock)).toBe('Rnc2026Forte');
    // E a senha atual foi conferida contra o hash armazenado, na ordem certa.
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, 'antiga123');
  });

  it('troca de senha grava senhaAlteradaEm (revogação de sessões anteriores)', async () => {
    const usuario = await autenticarComo();
    verifyMock.mockResolvedValue(true);
    hashMock.mockResolvedValue('$argon2id$v=19$hash-novo');

    const resultado = await trocarSenha({
      senhaAtual: 'antiga123',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026Forte',
    });

    expect(resultado).toMatchObject({ ok: true });

    const argumento = primeiroArgumento<{
      where: unknown;
      data: { senhaAlteradaEm?: unknown };
    }>(usuarioDb.update);

    // O carimbo do momento da troca é o que permite `lib/sessao` recusar tokens
    // emitidos ANTES dela (`iat < senhaAlteradaEm`). Sem gravá-lo, trocar a senha
    // não corta as sessões que já estavam abertas com a senha antiga.
    expect(argumento.where).toEqual({ id: usuario.id });
    expect(argumento.data.senhaAlteradaEm).toBeInstanceOf(Date);
  });

  it('troca de senha recusa nova senha fora da política', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);
    hashMock.mockResolvedValue('$argon2id$v=19$hash-novo');

    // Só dígitos: viola a exigência de ao menos uma letra (T2.3).
    const resultado = await trocarSenha({
      senhaAtual: 'antiga123',
      novaSenha: '12345678',
      confirmacao: '12345678',
    });

    expect(resultado).toMatchObject({ ok: false });
    expect(mensagemDeFalha(resultado).trim()).not.toBe('');
    expect(usuarioDb.update).not.toHaveBeenCalled();
    expect(hashMock).not.toHaveBeenCalled();
  });

  it('troca de senha exige sessão ativa', async () => {
    // Sem cookie: o `beforeEach` zerou o armazém e nenhum login aconteceu.
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
    verifyMock.mockResolvedValue(true);
    hashMock.mockResolvedValue('$argon2id$v=19$hash-novo');

    // `exigirSessao()` lança quando não há sessão — a action não trata isso
    // como erro de formulário; quem chama redireciona para `/login`.
    await expect(
      trocarSenha({
        senhaAtual: 'antiga123',
        novaSenha: 'Rnc2026Forte',
        confirmacao: 'Rnc2026Forte',
      }),
    ).rejects.toThrow(ErroNaoAutenticado);

    expect(usuarioDb.update).not.toHaveBeenCalled();
    expect(hashMock).not.toHaveBeenCalled();
  });
});

/**
 * Log de auditoria (E8 · T8.1).
 *
 * §9 lista `login` entre as ações registradas — e **só o login**, não a
 * tentativa. O que trata credencial errada é o rate limit (5/15min, T2.4);
 * gravar cada erro no log encheria uma tabela append-only com ruído de quem
 * digitou a senha errada.
 */
describe('auditoria de autenticação', () => {
  it('o login bem-sucedido registra LOGIN com o usuário e o IP', async () => {
    const usuario = comUsuario();
    verifyMock.mockResolvedValue(true);

    await entrar({ username: usuario.username, senha: 'correta' });

    expect(logDb.create).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);

    expect(argumento.data).toMatchObject({
      usuarioId: usuario.id,
      acao: AcaoAuditoria.LOGIN,
      ip: '10.0.0.7',
    });
    // Login não pertence a RNC nenhuma: é o `null` que o mantém fora do
    // histórico de qualquer documento (a consulta de T8.2 filtra por relação).
    expect(argumento.data.rncId).toBeNull();
  });

  it('o login recusado não registra nada', async () => {
    comUsuario();
    verifyMock.mockResolvedValue(false);

    const resultado = await entrar({ username: 'admin', senha: 'errada' });

    expect(resultado).toMatchObject({ ok: false });
    // Tentativa falha é rate limit, não auditoria de §9. E registrar a falha
    // com o `usuarioId` do alvo permitiria a quem lesse o log inferir quais
    // contas existem — a mesma informação que a mensagem genérica esconde.
    expect(logDb.create).not.toHaveBeenCalled();
  });

  it('o login de usuário inexistente não registra nada', async () => {
    semUsuario();

    await entrar({ username: 'fantasma', senha: 'qualquer' });

    // Não há `usuarioId` para gravar, e a coluna é obrigatória: registrar aqui
    // exigiria inventar um autor.
    expect(logDb.create).not.toHaveBeenCalled();
  });

  it('a troca de senha registra SENHA_ALTERADA sem gravar a senha nova', async () => {
    const usuario = await autenticarComo();
    verifyMock.mockResolvedValue(true);
    hashMock.mockResolvedValue('$argon2id$v=19$hash-novo');

    await trocarSenha({
      senhaAtual: 'antiga123',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026Forte',
    });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);

    expect(argumento.data).toMatchObject({
      usuarioId: usuario.id,
      acao: AcaoAuditoria.SENHA_ALTERADA,
    });

    // Nem a senha em claro nem o hash entram no `detalhe`. `garantirSemSegredo`
    // **lança** ao encontrar qualquer um dos dois — uma senha em jsonb
    // append-only não tem como sair depois (o trigger recusa UPDATE e DELETE).
    const serializado = JSON.stringify(argumento.data.detalhe ?? {});
    expect(serializado).not.toContain('Rnc2026Forte');
    expect(serializado).not.toContain('antiga123');
    expect(serializado).not.toContain('$argon2id');
  });

  it('a troca de senha recusada não registra nada', async () => {
    await autenticarComo();
    // Senha atual errada: a action recusa antes de gravar.
    verifyMock.mockResolvedValue(false);
    hashMock.mockResolvedValue('$argon2id$v=19$hash-novo');

    const resultado = await trocarSenha({
      senhaAtual: 'errada',
      novaSenha: 'Rnc2026Forte',
      confirmacao: 'Rnc2026Forte',
    });

    expect(resultado).toMatchObject({ ok: false });
    // O log conta o que **aconteceu**, não o que foi tentado.
    expect(logDb.create).not.toHaveBeenCalled();
  });
});

/**
 * Anti-enumeração por tempo (Fase B — HASH_DUMMY).
 *
 * A versão anterior fazia curto-circuito para usuário inexistente
 * (`usuario ? await verificarSenha(...) : false`) e nunca chamava o Argon2 nesse
 * caso — o tempo de resposta, muito menor, denunciava qual conta NÃO existe. O
 * `HASH_DUMMY` é um hash Argon2id fixo verificado sempre que não há usuário, para
 * o custo do login ficar constante e não vazar existência de conta. Iguala o
 * TEMPO, nunca o RESULTADO: a recusa continua genérica e sem sessão.
 */
describe('anti-enumeração de login (HASH_DUMMY)', () => {
  it('verifica a senha mesmo para usuário inexistente, com o HASH_DUMMY', async () => {
    semUsuario();
    verifyMock.mockResolvedValue(false);

    await entrar({ username: 'fantasma', senha: 'qualquer-senha' });

    // O dummy é um hash Argon2id de verdade e não é o de nenhuma conta real.
    expect(typeof HASH_DUMMY).toBe('string');
    expect(HASH_DUMMY.length).toBeGreaterThan(0);
    expect(HASH_DUMMY).not.toBe(HASH_ARMAZENADO);

    // Ancorar o ARGUMENTO, não só a contagem: `verify(hash, senha)`, com o dummy
    // como hash. Um teste que só contasse chamadas passaria mesmo que a
    // implementação verificasse contra o hash errado.
    expect(verifyMock).toHaveBeenCalledWith(HASH_DUMMY, 'qualquer-senha');
  });

  it('o resultado lógico não muda com o hash dummy', async () => {
    semUsuario();
    verifyMock.mockResolvedValue(false);

    const inexistente = await entrar({ username: 'fantasma', senha: 'qualquer' });

    // Igualar o tempo não pode virar sessão nem revelar a conta: recusa genérica,
    // sem cookie.
    const mensagem = mensagemDeFalha(inexistente);
    expect(mensagem).not.toContain('fantasma');
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    // E byte a byte igual à recusa por senha errada de uma conta que existe — é o
    // que o dummy preserva ao entrar no caminho do usuário inexistente.
    comUsuario();
    verifyMock.mockResolvedValue(false);
    const senhaErrada = await entrar({ username: 'admin', senha: 'errada' });
    expect(mensagem).toBe(mensagemDeFalha(senhaErrada));
  });
});
