import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { AcaoAuditoria, ErroAutorizacao, Papel, validarPolitica } from '@rnc/core';
import { prisma } from '@rnc/db';
import { hash, verify } from '@node-rs/argon2';

import { entrar } from '@/app/actions/autenticacao';
import {
  criarUsuario,
  definirSituacaoUsuario,
  editarUsuario,
  resetarSenha,
} from '@/app/actions/usuarios';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD das server actions de usuário (@rnc/web, app/actions/usuarios):
 * `criarUsuario`, `editarUsuario`, `definirSituacaoUsuario` e `resetarSenha`.
 *
 * O banco vem do mock central `createPrismaMock()` (@rnc/db/test/prisma-mock), o
 * Argon2 vem mockado, `next/headers` devolve um armazém de cookies falso e
 * `next/cache` é mockado porque as actions de escrita chamam `revalidatePath`.
 * A sessão é aberta pela própria `entrar`, então o cookie é um token realmente
 * assinado e `lerSessao()` o valida como em produção.
 *
 * Invariantes que os casos protegem:
 *
 * - **Só RGQ cria conta e reseta senha** (escopo §2 e matriz §6). Não há
 *   autocadastro nem "esqueci minha senha".
 * - **A senha temporária devolvida é exatamente a que virou hash.** Com o mock
 *   do Argon2 devolvendo um valor fixo, uma implementação que hasheasse outra
 *   string passaria em qualquer asserção que só contasse chamadas — e a senha
 *   entregue à pessoa não abriria a conta. Por isso o argumento é ancorado.
 * - **A temporária satisfaz a política mínima**, verificada com o
 *   `validarPolitica` de verdade do core: senão o primeiro login recusaria a
 *   senha que o RGQ acabou de entregar e a conta nasceria travada.
 * - **O sistema nunca fica sem RGQ ativo** (§2), nos dois caminhos: inativar e
 *   rebaixar.
 * - **`username` é imutável** (aparece no carimbo de assinatura) e o hash nunca
 *   sai no retorno.
 */

const { armazemCookies, cabecalhos } = vi.hoisted(() => {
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

// As actions de escrita revalidam a rota; fora do runtime do Next isto quebra.
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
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
const setorDb = prisma.setor as unknown as DelegateMock;
const logDb = prisma.logAuditoria as unknown as DelegateMock;
const hashMock = hash as unknown as Mock;
const verifyMock = verify as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado-do-admin';
const HASH_NOVO = '$argon2id$v=19$hash-novo-da-senha-temporaria';

type Usuario = {
  id: string;
  username: string;
  nome: string;
  papel: Papel;
  setorId: string | null;
  senhaHash: string;
  ativo: boolean;
  precisaTrocarSenha: boolean;
  ultimoLoginEm: Date | null;
};

const RGQ: Usuario = {
  id: 'u-rgq',
  username: 'admin',
  nome: 'Administrador do Sistema',
  papel: Papel.RGQ,
  setorId: 's-qualidade',
  senhaHash: HASH_ARMAZENADO,
  ativo: true,
  precisaTrocarSenha: false,
  ultimoLoginEm: null,
};

const SETOR = { id: 's-producao', nome: 'Produção', ativo: true };

const DADOS_NOVO_USUARIO = {
  username: 'jsilva',
  nome: 'João da Silva',
  setorId: SETOR.id,
  papel: Papel.COMUM,
};

/** Usuários que o banco falso conhece, indexados por id. */
const usuarios = new Map<string, Usuario>();

function registrar(dados: Partial<Usuario> = {}): Usuario {
  const usuario: Usuario = { ...RGQ, ...dados };
  usuarios.set(usuario.id, usuario);
  return usuario;
}

/** Usuário comum já existente, alvo das edições e do reset. */
function registrarAlvo(dados: Partial<Usuario> = {}): Usuario {
  return registrar({
    id: 'u-alvo',
    username: 'mrocha',
    nome: 'Marina Rocha',
    papel: Papel.COMUM,
    setorId: SETOR.id,
    ...dados,
  });
}

/**
 * Liga o banco falso.
 *
 * `usuario.findUnique` despacha pelo formato do `where` porque três coisas
 * diferentes o consultam no mesmo teste: `lerSessao()` busca por `id`, as
 * actions carregam o alvo por `id` e a checagem de duplicidade busca por
 * `username`. Um `mockResolvedValue` único devolveria o mesmo usuário para
 * todas e mascararia o caso de username já cadastrado.
 */
function ligarBanco(): void {
  usuarioDb.findUnique.mockImplementation(async (argumento: unknown) => {
    const where =
      (argumento as { where?: { id?: unknown; username?: unknown } } | undefined)?.where ?? {};

    if (typeof where.id === 'string') {
      return usuarios.get(where.id) ?? null;
    }
    if (typeof where.username === 'string') {
      const alvo = where.username;
      return [...usuarios.values()].find((usuario) => usuario.username === alvo) ?? null;
    }
    return null;
  });

  usuarioDb.findFirst.mockImplementation(async (argumento: unknown) => {
    const where =
      (argumento as { where?: { username?: unknown } } | undefined)?.where ?? {};
    if (typeof where.username === 'string') {
      const alvo = where.username;
      return [...usuarios.values()].find((usuario) => usuario.username === alvo) ?? null;
    }
    return null;
  });

  usuarioDb.create.mockImplementation(async (argumento: unknown) => ({
    ...RGQ,
    id: 'u-novo',
    ...((argumento as { data?: Record<string, unknown> })?.data ?? {}),
  }));

  usuarioDb.update.mockImplementation(async (argumento: unknown) => {
    const { where, data } =
      (argumento as { where?: { id?: string }; data?: Record<string, unknown> }) ?? {};
    const base = usuarios.get(where?.id ?? '') ?? RGQ;
    return { ...base, ...(data ?? {}) };
  });

  // Total de RGQ ativos: cada teste que depende da invariante ajusta o seu.
  usuarioDb.count.mockResolvedValue(2);

  setorDb.findUnique.mockResolvedValue(SETOR);
  setorDb.findMany.mockResolvedValue([SETOR]);
}

/**
 * Primeiro argumento da primeira chamada de um mock, com guarda explícita.
 * (O `tsconfig` liga `noUncheckedIndexedAccess`, então indexar `calls[0]` direto
 * não compila — e a guarda dá uma mensagem útil quando a chamada não aconteceu.)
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
 * Extrai a senha temporária de um sucesso, provando que ela veio e não é vazia.
 * Ela aparece UMA única vez, no retorno da action, para o RGQ entregar à pessoa.
 */
function senhaTemporariaDe(resultado: unknown): string {
  const valor = resultado as { ok?: unknown; senhaTemporaria?: unknown };
  if (valor.ok !== true) {
    throw new Error(`esperava { ok: true }, recebido: ${JSON.stringify(resultado)}`);
  }
  if (typeof valor.senhaTemporaria !== 'string' || valor.senhaTemporaria.trim() === '') {
    throw new Error(
      `esperava senha temporária não vazia, recebido: ${JSON.stringify(resultado)}`,
    );
  }
  return valor.senhaTemporaria;
}

/**
 * Aceita as duas formas legítimas de recusa por autorização: retorno
 * `{ ok: false, mensagem }` ou `ErroAutorizacao` lançado por
 * `exigirPapelNaSessao`. O que nenhum caso aceita é a operação acontecer — isso
 * cada teste assere sobre o delegate correspondente.
 *
 * O ramo de exceção exige `ErroAutorizacao` especificamente, não um `Error`
 * qualquer: aceitar qualquer erro deixaria um `TypeError` de implementação
 * quebrada (ou um `ZodError`) passar por "recusado por papel", que é justamente
 * a invariante do escopo §2 que estes casos protegem.
 */
async function esperarRecusa(executar: () => Promise<unknown>): Promise<void> {
  let lancado: unknown = null;
  let resultado: unknown = null;

  try {
    resultado = await executar();
  } catch (erro) {
    lancado = erro;
  }

  if (lancado === null) {
    expect(mensagemDeFalha(resultado).trim()).not.toBe('');
  } else {
    expect(lancado).toBeInstanceOf(ErroAutorizacao);
  }
}

/**
 * Autentica de verdade (grava o cookie de sessão pela própria action) e devolve
 * o usuário logado. Os mocks são limpos no fim para que cada teste assere só as
 * chamadas que ele mesmo provocou — `clearAllMocks` zera o histórico e preserva
 * as implementações configuradas em `ligarBanco()`.
 */
async function autenticarComo(dados: Partial<Usuario> = {}): Promise<Usuario> {
  const usuario = registrar(dados);
  verifyMock.mockResolvedValue(true);

  const resultado = await entrar({ username: usuario.username, senha: 'senha-correta' });
  expect(resultado).toMatchObject({ ok: true });

  vi.clearAllMocks();
  return usuario;
}

beforeEach(() => {
  vi.clearAllMocks();
  // O rate limit é um `Map` de módulo: sem zerar, o login de um teste contamina
  // o do próximo.
  limparTudo();
  armazemCookies.zerar();
  cabecalhos.zerar();
  cabecalhos.definir('x-forwarded-for', '10.0.0.7');
  usuarios.clear();
  ligarBanco();
});

describe('criarUsuario', () => {
  it('RGQ cria usuário com senha temporária e troca obrigatória', async () => {
    await autenticarComo();
    hashMock.mockResolvedValue(HASH_NOVO);

    const resultado = await criarUsuario(DADOS_NOVO_USUARIO);
    const senhaTemporaria = senhaTemporariaDe(resultado);

    expect(usuarioDb.create).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(usuarioDb.create);
    expect(argumento.data).toMatchObject({
      username: 'jsilva',
      nome: 'João da Silva',
      setorId: SETOR.id,
      papel: Papel.COMUM,
      ativo: true,
      // Escopo §2: a temporária força a troca no primeiro login.
      precisaTrocarSenha: true,
      senhaHash: HASH_NOVO,
    });

    // A senha em claro nunca é gravada — só o hash vai para o banco.
    expect(JSON.stringify(argumento.data)).not.toContain(senhaTemporaria);
  });

  it('a senha temporária devolvida é a que virou hash', async () => {
    await autenticarComo();
    hashMock.mockResolvedValue(HASH_NOVO);

    const resultado = await criarUsuario(DADOS_NOVO_USUARIO);
    const senhaTemporaria = senhaTemporariaDe(resultado);

    // Com o mock do Argon2 devolvendo o mesmo hash para qualquer entrada, uma
    // implementação que hasheasse OUTRA string (a senha do RGQ, uma segunda
    // temporária gerada depois do hash) passaria em toda asserção de contagem —
    // e a senha entregue à pessoa não abriria a conta. Só ancorar o argumento
    // pega isso.
    expect(hashMock).toHaveBeenCalledTimes(1);
    expect(primeiroArgumento<string>(hashMock)).toBe(senhaTemporaria);
  });

  it('a senha temporária gerada satisfaz a política mínima', async () => {
    await autenticarComo();
    hashMock.mockResolvedValue(HASH_NOVO);

    const senhaTemporaria = senhaTemporariaDe(await criarUsuario(DADOS_NOVO_USUARIO));

    // `validarPolitica` de verdade, a mesma que a tela de troca vai aplicar no
    // primeiro login: `[]` é o único resultado que não trava a conta recém-criada.
    expect(validarPolitica(senhaTemporaria, { username: DADOS_NOVO_USUARIO.username })).toEqual(
      [],
    );
  });

  it('perfil não RGQ não cria usuário', async () => {
    await autenticarComo({ papel: Papel.COMUM });
    hashMock.mockResolvedValue(HASH_NOVO);

    await esperarRecusa(() => criarUsuario(DADOS_NOVO_USUARIO));

    // Escopo §2: não existe autocadastro — só o RGQ cria conta.
    expect(usuarioDb.create).not.toHaveBeenCalled();
    // A guarda de papel vem ANTES de gerar e hashear a temporária: Argon2 é caro
    // por projeto, e sem esta asserção uma implementação que hasheasse primeiro
    // e só depois checasse o perfil passaria (mesma âncora dos casos 5 e 12).
    expect(hashMock).not.toHaveBeenCalled();
  });

  it('recusa username já cadastrado', async () => {
    await autenticarComo();
    registrar({ id: 'u-jsilva', username: 'jsilva', nome: 'João da Silva', papel: Papel.COMUM });
    hashMock.mockResolvedValue(HASH_NOVO);

    const resultado = await criarUsuario(DADOS_NOVO_USUARIO);

    expect(mensagemDeFalha(resultado).trim()).not.toBe('');
    expect(usuarioDb.create).not.toHaveBeenCalled();
    // Argon2 é caro por projeto: a checagem tem que vir ANTES do hash.
    expect(hashMock).not.toHaveBeenCalled();
  });
});

describe('editarUsuario', () => {
  it('edita nome, setor e perfil', async () => {
    await autenticarComo();
    const alvo = registrarAlvo();
    usuarioDb.count.mockResolvedValue(2);

    const resultado = await editarUsuario({
      id: alvo.id,
      nome: 'Marina Rocha Lima',
      setorId: 's-expedicao',
      papel: Papel.LIDER_SETOR,
      ativo: true,
    });

    expect(resultado).toMatchObject({ ok: true });
    expect(usuarioDb.update).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ where: unknown; data: Record<string, unknown> }>(
      usuarioDb.update,
    );
    expect(argumento.where).toEqual({ id: alvo.id });
    expect(argumento.data).toMatchObject({
      nome: 'Marina Rocha Lima',
      setorId: 's-expedicao',
      papel: Papel.LIDER_SETOR,
    });

    // `username` é imutável (decisão 2 do plano): ele aparece no carimbo de
    // assinatura, que é derivado na renderização — deixá-lo entrar no `data`
    // reescreveria retroativamente assinaturas já dadas.
    expect(Object.keys(argumento.data)).not.toContain('username');
  });

  it('bloqueia rebaixar o último RGQ ativo', async () => {
    await autenticarComo();
    const alvo = registrarAlvo({
      id: 'u-rgq2',
      username: 'cqualidade',
      nome: 'Carla Qualidade',
      papel: Papel.RGQ,
      ativo: true,
    });
    usuarioDb.count.mockResolvedValue(1);

    const resultado = await editarUsuario({
      id: alvo.id,
      nome: alvo.nome,
      setorId: SETOR.id,
      papel: Papel.COMUM,
      ativo: true,
    });

    // Segundo caminho da invariante do escopo §2: a conta segue ativa, mas o
    // sistema ficaria sem ninguém que administra cadastros.
    expect(mensagemDeFalha(resultado).trim()).not.toBe('');
    expect(usuarioDb.update).not.toHaveBeenCalled();
  });
});

describe('definirSituacaoUsuario', () => {
  it('bloqueia inativar o último RGQ ativo', async () => {
    await autenticarComo();
    const alvo = registrarAlvo({
      id: 'u-rgq2',
      username: 'cqualidade',
      nome: 'Carla Qualidade',
      papel: Papel.RGQ,
      ativo: true,
    });
    usuarioDb.count.mockResolvedValue(1);

    const resultado = await definirSituacaoUsuario({ id: alvo.id, ativo: false });

    expect(mensagemDeFalha(resultado).trim()).not.toBe('');
    expect(usuarioDb.update).not.toHaveBeenCalled();

    // O total precisa ser de RGQ ATIVOS. Contar RGQ inativo junto deixaria a
    // invariante passar com zero administrador de fato — e o sistema fecharia
    // para todo mundo sem nenhum aviso.
    const argumento = primeiroArgumento<{ where: Record<string, unknown> }>(usuarioDb.count);
    expect(argumento.where).toEqual({ papel: Papel.RGQ, ativo: true });
  });

  it('inativa RGQ quando existe outro RGQ ativo', async () => {
    await autenticarComo();
    const alvo = registrarAlvo({
      id: 'u-rgq2',
      username: 'cqualidade',
      nome: 'Carla Qualidade',
      papel: Papel.RGQ,
      ativo: true,
    });
    usuarioDb.count.mockResolvedValue(2);

    const resultado = await definirSituacaoUsuario({ id: alvo.id, ativo: false });

    expect(resultado).toMatchObject({ ok: true });
    expect(usuarioDb.update).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ where: unknown; data: { ativo?: unknown } }>(
      usuarioDb.update,
    );
    expect(argumento.where).toEqual({ id: alvo.id });
    // Inativa, não apaga: o histórico das RNC da pessoa tem que sobreviver.
    expect(argumento.data.ativo).toBe(false);
  });
});

describe('resetarSenha', () => {
  it('reset de senha grava hash novo, exige troca e devolve a senha uma única vez', async () => {
    await autenticarComo();
    const alvo = registrarAlvo();
    hashMock.mockResolvedValue(HASH_NOVO);

    const resultado = await resetarSenha({ id: alvo.id });
    const senhaTemporaria = senhaTemporariaDe(resultado);

    expect(usuarioDb.update).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ where: unknown; data: Record<string, unknown> }>(
      usuarioDb.update,
    );
    expect(argumento.where).toEqual({ id: alvo.id });
    expect(argumento.data.senhaHash).toBe(HASH_NOVO);
    expect(argumento.data.precisaTrocarSenha).toBe(true);

    // O hash gravado é o da senha entregue — senão a pessoa recebe uma senha
    // que não abre a conta.
    expect(primeiroArgumento<string>(hashMock)).toBe(senhaTemporaria);
    // A senha em claro não vai para o banco...
    expect(JSON.stringify(argumento.data)).not.toContain(senhaTemporaria);
    // ...e o primeiro login precisa aceitá-la.
    expect(validarPolitica(senhaTemporaria, { username: alvo.username })).toEqual([]);
  });

  it('reset de senha nunca devolve o hash armazenado', async () => {
    await autenticarComo();
    const alvo = registrarAlvo({ senhaHash: HASH_ARMAZENADO });
    hashMock.mockResolvedValue(HASH_NOVO);

    const resultado = await resetarSenha({ id: alvo.id });
    const serializado = JSON.stringify(resultado);

    expect(resultado).not.toHaveProperty('senhaHash');
    expect(serializado).not.toContain(HASH_ARMAZENADO);
    expect(serializado).not.toContain(HASH_NOVO);
    // Mesmo padrão do teste de `entrar`: nem o prefixo do algoritmo escapa.
    expect(serializado).not.toContain('argon2');
  });

  it('perfil não RGQ não reseta senha de ninguém', async () => {
    await autenticarComo({ papel: Papel.LIDER_SETOR });
    const alvo = registrarAlvo();
    hashMock.mockResolvedValue(HASH_NOVO);

    await esperarRecusa(() => resetarSenha({ id: alvo.id }));

    // Escopo §2: só o RGQ reseta senha. Líder de setor só ganha visibilidade.
    expect(usuarioDb.update).not.toHaveBeenCalled();
    expect(hashMock).not.toHaveBeenCalled();
  });
});

describe('sessão', () => {
  it('exige sessão', async () => {
    // Sem cookie: o `beforeEach` zerou o armazém e nenhum login aconteceu.
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
    hashMock.mockResolvedValue(HASH_NOVO);

    // `exigirSessao()` lança — a action não trata isso como erro de formulário;
    // quem chama redireciona para `/login`.
    //
    // O erro é ancorado por TIPO de propósito: com um `rejects.toThrow()` solto,
    // uma implementação que pusesse `schema.parse` antes de `exigirSessao()`
    // satisfaria o teste com um `ZodError` e a guarda de sessão nunca seria
    // provada. Este é o único caso que fixa a ordem da espinha da action.
    await expect(criarUsuario(DADOS_NOVO_USUARIO)).rejects.toThrow(ErroNaoAutenticado);
    await expect(
      editarUsuario({
        id: 'u-alvo',
        nome: 'Marina Rocha',
        setorId: SETOR.id,
        papel: Papel.COMUM,
        ativo: true,
      }),
    ).rejects.toThrow(ErroNaoAutenticado);
    await expect(definirSituacaoUsuario({ id: 'u-alvo', ativo: false })).rejects.toThrow(
      ErroNaoAutenticado,
    );
    await expect(resetarSenha({ id: 'u-alvo' })).rejects.toThrow(ErroNaoAutenticado);

    expect(usuarioDb.create).not.toHaveBeenCalled();
    expect(usuarioDb.update).not.toHaveBeenCalled();
    expect(hashMock).not.toHaveBeenCalled();
  });
});

/**
 * Log de auditoria dos usuários (E8 · T8.1).
 *
 * §9 lista "alteração de usuário" entre as ações registradas. Aqui a regra mais
 * dura é a que **não** aparece no `detalhe`: nem a senha temporária, nem o hash,
 * nem a senha em claro. `garantirSemSegredo` **lança** ao encontrar qualquer uma
 * — e a transação inteira é desfeita, o que é o comportamento barato comparado a
 * uma credencial gravada para sempre num jsonb append-only.
 */
describe('auditoria dos usuários', () => {
  it('a criação registra USUARIO_CRIADO sem a senha temporária', async () => {
    const rgq = await autenticarComo();
    hashMock.mockResolvedValue(HASH_NOVO);

    const resultado = await criarUsuario(DADOS_NOVO_USUARIO);
    const senhaTemporaria = senhaTemporariaDe(resultado);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);

    expect(argumento.data).toMatchObject({
      usuarioId: rgq.id,
      acao: AcaoAuditoria.USUARIO_CRIADO,
      ip: '10.0.0.7',
    });

    // O username, o setor e o perfil são o que interessa auditar; a senha
    // temporária aparece **uma única vez**, no retorno da action, para o RGQ
    // entregar à pessoa (§2). Ela é credencial de vida curta, não de vida
    // nenhuma — e o log não tem como ser limpo depois.
    const serializado = JSON.stringify(argumento.data.detalhe);
    expect(serializado).toContain(DADOS_NOVO_USUARIO.username);
    expect(serializado).not.toContain(senhaTemporaria);
    expect(serializado).not.toContain(HASH_NOVO);
  });

  it('a edição de usuário registra antes e depois de perfil e setor', async () => {
    await autenticarComo();
    const alvo = registrarAlvo({ papel: Papel.COMUM, setorId: SETOR.id });

    await editarUsuario({
      id: alvo.id,
      nome: alvo.nome,
      setorId: 's-qualidade',
      papel: Papel.LIDER_SETOR,
      ativo: true,
    });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);
    const detalhe = argumento.data.detalhe as { alteracoes?: unknown };

    expect(argumento.data.acao).toBe(AcaoAuditoria.USUARIO_ALTERADO);

    // Perfil e setor são o que muda **poder** dentro do sistema: promover
    // alguém a RGQ é a alteração mais sensível que existe no cadastro (§2), e
    // sem o antes/depois a trilha não diz de onde a pessoa veio.
    expect(detalhe.alteracoes).toEqual(
      expect.arrayContaining([
        { campo: 'papel', antes: Papel.COMUM, depois: Papel.LIDER_SETOR },
        { campo: 'setorId', antes: SETOR.id, depois: 's-qualidade' },
      ]),
    );
  });

  it('a inativação e a reativação registram ações próprias', async () => {
    await autenticarComo();
    const alvo = registrarAlvo({ ativo: true });

    await definirSituacaoUsuario({ id: alvo.id, ativo: false });

    expect(
      primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create).data.acao,
    ).toBe(AcaoAuditoria.USUARIO_INATIVADO);

    vi.clearAllMocks();
    ligarBanco();
    registrarAlvo({ ativo: false });

    await definirSituacaoUsuario({ id: 'u-alvo', ativo: true });

    // Par obrigatório: inativar e reativar são fatos diferentes. Uma ação só
    // obrigaria quem lê a trilha a abrir o `detalhe` de cada linha para saber o
    // que aconteceu — e inativar é o que **corta o acesso** de alguém (§2).
    expect(
      primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create).data.acao,
    ).toBe(AcaoAuditoria.USUARIO_REATIVADO);
  });

  it('o reset de senha registra a ação sem a senha temporária', async () => {
    const rgq = await autenticarComo();
    const alvo = registrarAlvo();
    hashMock.mockResolvedValue(HASH_NOVO);

    const resultado = await resetarSenha({ id: alvo.id });
    const senhaTemporaria = senhaTemporariaDe(resultado);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);

    expect(argumento.data).toMatchObject({
      usuarioId: rgq.id,
      acao: AcaoAuditoria.SENHA_RESETADA,
    });

    // Quem resetou e **para quem** — as duas pontas do ato. A senha entregue
    // fica de fora: gravá-la num log append-only daria a qualquer um com acesso
    // de leitura ao banco a credencial de primeiro login de todo mundo.
    const serializado = JSON.stringify(argumento.data.detalhe);
    expect(serializado).toContain(alvo.id);
    expect(serializado).not.toContain(senhaTemporaria);
    expect(serializado).not.toContain(HASH_NOVO);
  });

  it('cadastro recusado não registra nada', async () => {
    await autenticarComo();
    // Username já cadastrado: a action recusa antes de gerar a senha.
    registrar({ id: 'u-existente', username: DADOS_NOVO_USUARIO.username });

    const resultado = await criarUsuario(DADOS_NOVO_USUARIO);

    expect(mensagemDeFalha(resultado)).not.toBe('');
    // O log conta o que **aconteceu**, não o que foi tentado.
    expect(logDb.create).not.toHaveBeenCalled();
  });

  it('bloqueio do último RGQ não registra nada', async () => {
    await autenticarComo();
    const alvo = registrarAlvo({ papel: Papel.RGQ, ativo: true });
    // Um RGQ ativo no sistema inteiro: inativá-lo é bloqueio duro (§2).
    usuarioDb.count.mockResolvedValue(1);

    const resultado = await definirSituacaoUsuario({ id: alvo.id, ativo: false });

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(usuarioDb.update).not.toHaveBeenCalled();
    expect(logDb.create).not.toHaveBeenCalled();
  });
});
