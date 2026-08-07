import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { AcaoAuditoria, ErroAutorizacao, Papel, STATUS_EM_ABERTO } from '@rnc/core';
import { prisma } from '@rnc/db';
import { verify } from '@node-rs/argon2';

import { entrar } from '@/app/actions/autenticacao';
import { criarSetor, definirSituacaoSetor, renomearSetor } from '@/app/actions/setores';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD das server actions de setor (@rnc/web, app/actions/setores):
 * `criarSetor`, `renomearSetor` e `definirSituacaoSetor`.
 *
 * O que está sob teste é a espinha da action (sessão → papel → Zod → banco →
 * revalidar), não o Prisma. O banco vem do mock central `createPrismaMock()`
 * (@rnc/db/test/prisma-mock), `next/headers` devolve um armazém de cookies falso
 * e `next/cache` é mockado porque as actions de escrita chamam `revalidatePath`,
 * que estoura fora do runtime do Next.
 *
 * A sessão é aberta pela própria `entrar`, com o Argon2 mockado: assim o cookie
 * é um token realmente assinado e `lerSessao()` o valida como em produção, em
 * vez de o teste fingir uma sessão que nunca existiu.
 *
 * Três invariantes que os casos abaixo protegem:
 *
 * - **Só RGQ administra cadastros** (matriz §6). Líder de setor só ganha
 *   visibilidade.
 * - **Nome duplicado é checado sem caixa.** O `@unique` do Postgres é sensível a
 *   maiúsculas e deixaria "Produção" e "produção" conviverem.
 * - **Inativar setor com impacto é AVISO com confirmação** (§5.10), e a action
 *   **reconta no servidor** — confiar num aviso já exibido no cliente não
 *   protege chamada direta nem dado que mudou no meio. Reativar nunca avisa.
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
const rncDb = prisma.rnc as unknown as DelegateMock;
const verifyMock = verify as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado-do-admin';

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

const SETOR = {
  id: 's-producao',
  nome: 'Produção',
  ativo: true,
  criadoEm: new Date('2026-01-05T12:00:00Z'),
};

/** Usuários que o banco falso conhece, indexados por id. */
const usuarios = new Map<string, Usuario>();

function registrar(dados: Partial<Usuario> = {}): Usuario {
  const usuario: Usuario = { ...RGQ, ...dados };
  usuarios.set(usuario.id, usuario);
  return usuario;
}

/**
 * Liga o banco falso.
 *
 * `usuario.findUnique` despacha pelo formato do `where` porque duas coisas
 * diferentes o consultam no mesmo teste: `lerSessao()` busca por `id` e as
 * checagens de cadastro buscam por `username`. Um `mockResolvedValue` único
 * devolveria o mesmo usuário para as duas e mascararia o caso de duplicidade.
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

  usuarioDb.update.mockImplementation(async (argumento: unknown) => {
    const { where, data } =
      (argumento as { where?: { id?: string }; data?: Record<string, unknown> }) ?? {};
    const base = usuarios.get(where?.id ?? '') ?? RGQ;
    return { ...base, ...(data ?? {}) };
  });

  usuarioDb.count.mockResolvedValue(0);

  setorDb.findUnique.mockResolvedValue(SETOR);
  setorDb.findFirst.mockResolvedValue(null);
  setorDb.findMany.mockResolvedValue([SETOR]);
  setorDb.create.mockImplementation(async (argumento: unknown) => ({
    ...SETOR,
    ...((argumento as { data?: Record<string, unknown> })?.data ?? {}),
  }));
  setorDb.update.mockImplementation(async (argumento: unknown) => ({
    ...SETOR,
    ...((argumento as { data?: Record<string, unknown> })?.data ?? {}),
  }));

  rncDb.count.mockResolvedValue(0);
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
 * Aceita as duas formas legítimas de recusa por autorização: retorno
 * `{ ok: false, mensagem }` ou `ErroAutorizacao` lançado por
 * `exigirPapelNaSessao`. O que nenhum caso aceita é a operação acontecer — isso
 * cada teste assere sobre o delegate correspondente.
 *
 * O ramo de exceção exige `ErroAutorizacao` especificamente, não um `Error`
 * qualquer: aceitar qualquer erro deixaria um `TypeError` de implementação
 * quebrada (ou um `ZodError`) passar por "recusado por papel", que é justamente
 * a invariante da matriz §6 que estes casos protegem.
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

describe('criarSetor', () => {
  it('RGQ cria setor com o nome normalizado', async () => {
    await autenticarComo();

    const resultado = await criarSetor({ nome: '  Expedição ' });

    expect(resultado).toMatchObject({ ok: true });
    expect(setorDb.create).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ data: { nome?: unknown } }>(setorDb.create);
    // O `trim` do schema tem que chegar até o banco: gravar '  Expedição ' cria
    // um setor que nenhuma busca por nome encontra.
    expect(argumento.data.nome).toBe('Expedição');
  });

  it('perfil não RGQ não cria setor', async () => {
    await autenticarComo({ papel: Papel.LIDER_SETOR });

    await esperarRecusa(() => criarSetor({ nome: 'Expedição' }));

    // Matriz §6: líder de setor só ganha visibilidade, não administra cadastro.
    expect(setorDb.create).not.toHaveBeenCalled();
  });

  it('recusa setor com nome já existente ignorando maiúsculas', async () => {
    await autenticarComo();
    setorDb.findFirst.mockResolvedValue({ ...SETOR, nome: 'Produção' });

    const resultado = await criarSetor({ nome: 'produção' });

    expect(mensagemDeFalha(resultado).trim()).not.toBe('');
    expect(setorDb.create).not.toHaveBeenCalled();

    // Ancorar o ARGUMENTO, não só o `create` ausente: o `@unique` do Postgres é
    // sensível a caixa, então uma busca sem `mode: 'insensitive'` devolveria
    // `null` em produção, o `create` passaria e "Produção" e "produção"
    // conviveriam. Com o mock devolvendo um setor para qualquer consulta, só a
    // asserção sobre o `where` pega isso.
    const argumento = primeiroArgumento<{ where: { nome?: unknown } }>(setorDb.findFirst);
    expect(argumento.where.nome).toMatchObject({ equals: 'produção', mode: 'insensitive' });
  });
});

describe('renomearSetor', () => {
  it('renomeia setor existente', async () => {
    await autenticarComo();

    const resultado = await renomearSetor({ id: SETOR.id, nome: 'Expedição e Logística' });

    expect(resultado).toMatchObject({ ok: true });
    expect(setorDb.update).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ where: unknown; data: { nome?: unknown } }>(
      setorDb.update,
    );
    expect(argumento.where).toEqual({ id: SETOR.id });
    expect(argumento.data.nome).toBe('Expedição e Logística');
  });
});

describe('definirSituacaoSetor', () => {
  it('avisa antes de inativar setor com usuários ativos, sem gravar', async () => {
    await autenticarComo();
    usuarioDb.count.mockResolvedValue(2);
    rncDb.count.mockResolvedValue(0);

    const resultado = await definirSituacaoSetor({ id: SETOR.id, ativo: false });

    expect(resultado).toMatchObject({
      ok: false,
      confirmacaoNecessaria: true,
      impedimentos: ['USUARIOS_ATIVOS'],
      contagens: { usuariosAtivos: 2, rncsEmAberto: 0 },
    });
    // O aviso NÃO grava: quem confirma é o segundo envio.
    expect(setorDb.update).not.toHaveBeenCalled();

    // Só usuário ATIVO do setor segura a inativação — contar os já inativados
    // faria todo setor antigo pedir confirmação para sempre.
    const argumento = primeiroArgumento<{ where: Record<string, unknown> }>(usuarioDb.count);
    expect(argumento.where).toMatchObject({ setorId: SETOR.id, ativo: true });
  });

  it('inativa o setor quando a confirmação vem junto', async () => {
    await autenticarComo();
    usuarioDb.count.mockResolvedValue(2);
    rncDb.count.mockResolvedValue(0);

    const resultado = await definirSituacaoSetor({
      id: SETOR.id,
      ativo: false,
      confirmado: true,
    });

    expect(resultado).toMatchObject({ ok: true });
    expect(setorDb.update).toHaveBeenCalledTimes(1);

    // A action RECONTA no servidor mesmo com `confirmado: true` (decisão 3 do
    // plano). Confiar num aviso já exibido no cliente não protege contra chamada
    // direta nem contra dado que mudou entre o aviso e a confirmação — sem estas
    // duas asserções, uma implementação que grava direto ao ver `confirmado`
    // passaria e a proteção existiria só no texto do plano.
    expect(usuarioDb.count).toHaveBeenCalled();
    expect(rncDb.count).toHaveBeenCalled();

    const argumento = primeiroArgumento<{ where: unknown; data: { ativo?: unknown } }>(
      setorDb.update,
    );
    expect(argumento.where).toEqual({ id: SETOR.id });
    // Inativa, não apaga: o histórico das RNC daquele setor tem que sobreviver.
    expect(argumento.data.ativo).toBe(false);
  });

  it('inativa direto o setor sem usuários ativos nem RNC em aberto', async () => {
    await autenticarComo();
    usuarioDb.count.mockResolvedValue(0);
    rncDb.count.mockResolvedValue(0);

    const resultado = await definirSituacaoSetor({ id: SETOR.id, ativo: false });

    expect(resultado).toMatchObject({ ok: true });
    // Sem impedimento não há o que avisar — pedir confirmação aqui seria ruído.
    expect(resultado).not.toHaveProperty('confirmacaoNecessaria');
    expect(setorDb.update).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ data: { ativo?: unknown } }>(setorDb.update);
    expect(argumento.data.ativo).toBe(false);
  });

  it('conta como RNC em aberto apenas os status não encerrados', async () => {
    await autenticarComo();
    usuarioDb.count.mockResolvedValue(0);
    rncDb.count.mockResolvedValue(3);

    const resultado = await definirSituacaoSetor({ id: SETOR.id, ativo: false });

    expect(resultado).toMatchObject({
      ok: false,
      confirmacaoNecessaria: true,
      impedimentos: ['RNC_EM_ABERTO'],
      contagens: { usuariosAtivos: 0, rncsEmAberto: 3 },
    });
    expect(rncDb.count).toHaveBeenCalledTimes(1);

    const where = primeiroArgumento<{ where: Record<string, unknown> }>(rncDb.count).where;

    // A lista vem da constante do domínio importada de @rnc/core, nunca de um
    // array reescrito à mão aqui: contar RNC encerrada ou cancelada faria todo
    // setor antigo pedir confirmação para sempre.
    const status = (where.status as { in?: readonly string[] } | undefined)?.in ?? [];
    expect([...status].sort()).toEqual([...STATUS_EM_ABERTO].sort());

    // E os DOIS lados: a RNC prende o setor tanto como emitente quanto como
    // responsável. Cobrir só um deles deixaria metade do trabalho pendente
    // invisível no aviso.
    const lados = (where.OR ?? []) as Array<Record<string, unknown>>;
    expect(lados).toHaveLength(2);
    expect(lados.flatMap((lado) => Object.keys(lado)).sort()).toEqual([
      'emitenteSetorId',
      'responsavelSetorId',
    ]);
    for (const lado of lados) {
      expect(Object.values(lado)).toEqual([SETOR.id]);
    }
  });

  it('reativar setor não pede confirmação', async () => {
    await autenticarComo();
    usuarioDb.count.mockResolvedValue(9);
    rncDb.count.mockResolvedValue(9);

    const resultado = await definirSituacaoSetor({ id: SETOR.id, ativo: true });

    expect(resultado).toMatchObject({ ok: true });
    expect(resultado).not.toHaveProperty('confirmacaoNecessaria');

    // Reativar não tem impacto nenhum a avisar — mesmo com contagens altas, a
    // action nem gasta consulta. Uma implementação que contasse "por simetria"
    // devolveria `confirmacaoNecessaria` e travaria a reativação.
    expect(usuarioDb.count).not.toHaveBeenCalled();
    expect(rncDb.count).not.toHaveBeenCalled();

    const argumento = primeiroArgumento<{ data: { ativo?: unknown } }>(setorDb.update);
    expect(argumento.data.ativo).toBe(true);
  });
});

describe('sessão', () => {
  it('exige sessão', async () => {
    // Sem cookie: o `beforeEach` zerou o armazém e nenhum login aconteceu.
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    // `exigirSessao()` lança — a action não trata isso como erro de formulário;
    // quem chama redireciona para `/login`.
    //
    // O erro é ancorado por TIPO de propósito: com um `rejects.toThrow()` solto,
    // uma implementação que pusesse `schema.parse` antes de `exigirSessao()`
    // satisfaria o teste com um `ZodError` e a guarda de sessão nunca seria
    // provada. Este é o único caso que fixa a ordem da espinha da action.
    await expect(criarSetor({ nome: 'Expedição' })).rejects.toThrow(ErroNaoAutenticado);
    await expect(renomearSetor({ id: SETOR.id, nome: 'Expedição' })).rejects.toThrow(
      ErroNaoAutenticado,
    );
    await expect(definirSituacaoSetor({ id: SETOR.id, ativo: false })).rejects.toThrow(
      ErroNaoAutenticado,
    );

    expect(setorDb.create).not.toHaveBeenCalled();
    expect(setorDb.update).not.toHaveBeenCalled();
  });
});

/**
 * Log de auditoria dos setores (E8 · T8.1).
 *
 * §9 lista "alteração de setor" entre as ações registradas — e é ele que
 * responde "quem renomeou e quando", porque `Setor` **não tem** `atualizadoEm`
 * (§7 define o modelo como `id · nome · ativo · criadoEm`, e E3 registrou a
 * decisão de não acrescentar a coluna justamente por causa disto).
 *
 * O log entra em `$transaction` junto do `create`/`update`: sem isso, um setor
 * renomeado com o log falhando ficaria sem trilha, e um log gravado com o
 * `update` falhando registraria uma renomeação que não aconteceu.
 */
describe('auditoria dos setores', () => {
  it('a criação registra SETOR_CRIADO com o nome', async () => {
    const rgq = await autenticarComo();

    await criarSetor({ nome: 'Expedição' });

    expect(logDb.create).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);

    expect(argumento.data).toMatchObject({
      usuarioId: rgq.id,
      acao: AcaoAuditoria.SETOR_CRIADO,
      ip: '10.0.0.7',
    });
    // Cadastro não pertence a RNC nenhuma.
    expect(argumento.data.rncId).toBeNull();
    expect(JSON.stringify(argumento.data.detalhe)).toContain('Expedição');
  });

  it('a renomeação registra o nome anterior e o novo', async () => {
    await autenticarComo();
    setorDb.findUnique.mockResolvedValue({ ...SETOR, nome: 'Produção' });
    setorDb.findFirst.mockResolvedValue(null);

    await renomearSetor({ id: SETOR.id, nome: 'Produção Industrial' });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);

    expect(argumento.data.acao).toBe(AcaoAuditoria.SETOR_RENOMEADO);

    // Antes/depois em jsonb — o subtask literal de T8.1. Sem o nome anterior, a
    // trilha diria "renomeado para X" sem dizer de quê, e o setor não tem
    // nenhuma outra coluna que guarde a história.
    const serializado = JSON.stringify(argumento.data.detalhe);
    expect(serializado).toContain('Produção');
    expect(serializado).toContain('Produção Industrial');
  });

  it('a inativação registra as contagens que justificaram a confirmação', async () => {
    await autenticarComo();
    usuarioDb.count.mockResolvedValue(3);
    rncDb.count.mockResolvedValue(2);

    await definirSituacaoSetor({ id: SETOR.id, ativo: false, confirmado: true });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);
    const detalhe = argumento.data.detalhe as Record<string, unknown>;

    expect(argumento.data.acao).toBe(AcaoAuditoria.SETOR_INATIVADO);

    // §5.10 faz da inativação com vínculos um ato **consciente**: o aviso mostra
    // quantos usuários e quantas RNC ficam presos, e a pessoa confirma mesmo
    // assim. Guardar as contagens é o que permite, depois, entender por que a
    // decisão foi tomada — os números mudam no minuto seguinte.
    expect(detalhe.usuariosAtivos).toBe(3);
    expect(detalhe.rncsEmAberto).toBe(2);
  });

  it('a reativação registra ação própria', async () => {
    await autenticarComo();

    await definirSituacaoSetor({ id: SETOR.id, ativo: true });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb.create);

    // Par obrigatório do caso anterior: inativar e reativar são fatos
    // diferentes, e uma ação só ("SETOR_ALTERADO") obrigaria quem lê a trilha a
    // abrir o `detalhe` de cada linha para saber o que aconteceu.
    expect(argumento.data.acao).toBe(AcaoAuditoria.SETOR_REATIVADO);
    expect(argumento.data.acao).not.toBe(AcaoAuditoria.SETOR_INATIVADO);
  });

  it('a inativação que só avisa não registra nada', async () => {
    await autenticarComo();
    usuarioDb.count.mockResolvedValue(3);
    rncDb.count.mockResolvedValue(2);

    // Sem `confirmado`, a action devolve `confirmacaoNecessaria` **sem gravar**.
    const resultado = await definirSituacaoSetor({ id: SETOR.id, ativo: false });

    expect(resultado).toMatchObject({ ok: false, confirmacaoNecessaria: true });
    // Nada mudou no setor, então nada entra na trilha: o log conta o que
    // aconteceu, não o que foi perguntado.
    expect(setorDb.update).not.toHaveBeenCalled();
    expect(logDb.create).not.toHaveBeenCalled();
  });

  it('nome duplicado não registra nada', async () => {
    await autenticarComo();
    setorDb.findFirst.mockResolvedValue({ id: 'outro-setor' });

    const resultado = await criarSetor({ nome: 'Produção' });

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(logDb.create).not.toHaveBeenCalled();
  });
});
