import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import {
  AcaoAuditoria,
  AcaoTransicao,
  Disposicao,
  ErroAutorizacao,
  Papel,
  StatusRnc,
  transicao,
} from '@rnc/core';
import {
  designarResponsavel as designarNoBanco,
  prisma,
  registrarTratativa as registrarNoBanco,
} from '@rnc/db';
import { verify } from '@node-rs/argon2';
import { revalidatePath } from 'next/cache';

import { entrar } from '@/app/actions/autenticacao';
import { designarResponsavel, registrarTratativa } from '@/app/actions/tratativa';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD das server actions da tratativa (@rnc/web,
 * app/actions/tratativa) — E6 · T6.1, T6.2 e T6.4, casos 25 a 53 do plano.
 *
 * Montagem igual à de `rnc-actions.test.ts`: mock central do Prisma, Argon2
 * mockado, `next/headers` com armazém de cookies falso, `next/cache` mockado (as
 * duas actions revalidam rota), relógio congelado em 21/07/2026 e a sessão
 * aberta pela **própria** `entrar` — então o cookie é um token realmente
 * assinado e `lerSessao()` o valida como em produção.
 *
 * As duas funções de escrita de `@rnc/db` entram como `vi.fn()`: a guarda
 * otimista (`updateMany` + `count === 1`) tem cobertura própria em
 * `packages/db/test/rnc.test.ts`, e aqui o que importa é **o que a action manda
 * gravar** e **quem ela deixa passar**. `prisma.rnc.findFirst` continua real
 * (via mock central) porque é por ele que `obterRnc` aplica a visibilidade.
 *
 * E6 é a primeira épica que **muda o estado** de uma RNC, então quase todos os
 * casos aqui são de autorização. Quatro invariantes carregam o arquivo:
 *
 * - **Papel/pessoa errados LANÇAM `ErroAutorizacao`; estado errado devolve
 *   `{ ok: false }`.** São coisas diferentes: "você não pode fazer isso" é falha
 *   de permissão, "a RNC não está mais nesse estado" é resposta de formulário.
 *   Os erros são ancorados por **tipo** — um `rejects.toThrow()` solto seria
 *   satisfeito por um `ZodError` e deixaria de provar a ordem da espinha.
 * - **Só o designado preenche a tratativa** (T6.4). `podeExecutar(TRATAR, …)`
 *   autoriza pela **pessoa**, não pelo papel: o RGQ que não é o responsável não
 *   trata (caso 41), e o RGQ que é, trata (caso 42). Os dois só fazem sentido em
 *   par.
 * - **Quem designou vem da sessão** (caso 32), e **o estado esperado vem do
 *   `rnc.status` já autorizado**, nunca do cliente.
 * - **O estado de destino vem de `transicao()`** (E7 · T7.4). Até E6 ele era um
 *   literal dentro de `@rnc/db`; agora as duas actions o obtêm da máquina de
 *   estados e o repassam como `statusDestino`. As asserções da escrita passaram
 *   a cobrá-lo, e o caso final o confere contra a própria `transicao`.
 * - **Valida antes de assinar** (caso 46): Argon2id é caro e consome tentativa
 *   do rate limit.
 *
 * `LogAuditoria` não é asserido em lugar nenhum: a escrita é T8.1 (E8), e E6 só
 * deixa o ponto de inserção marcado.
 */

const { armazemCookies, cabecalhos } = vi.hoisted(() => {
  // Roda antes dos imports: `lib/sessao-token` cria o assinador a partir de
  // `SESSION_SECRET` no topo do módulo e o Vitest não carrega o `.env`.
  process.env.SESSION_SECRET = 'segredo-de-sessao-para-teste-0001';
  process.env.SESSION_COOKIE_SECURE = 'false';

  type RegistroCookie = { name: string; value: string; opcoes: Record<string, unknown> };

  const mapa = new Map<string, RegistroCookie>();
  const mapaCabecalhos = new Map<string, string>();

  return {
    /** Cabeçalhos falsos — o log de auditoria (T8.1) lê o IP da requisição. */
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
  // Mock central e único do Prisma (regra do reference doc rnc-db).
  const { createPrismaMock } = await import('@rnc/db/test/prisma-mock');
  return {
    prisma: createPrismaMock(),
    // A guarda otimista das duas escritas é testada em @rnc/db; aqui só se
    // observa o que a action manda gravar.
    designarResponsavel: vi.fn(),
    registrarTratativa: vi.fn(),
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
const setorDb = prisma.setor as unknown as DelegateMock;
const rncDb = prisma.rnc as unknown as DelegateMock;

const designarNoBancoMock = designarNoBanco as unknown as Mock;
const registrarNoBancoMock = registrarNoBanco as unknown as Mock;
const verifyMock = verify as unknown as Mock;
const revalidatePathMock = revalidatePath as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado';
const SENHA_CORRETA = 'senha-correta';

/** Instante congelado: 21/07/2026 12:00 em São Paulo (15:00 UTC). */
const AGORA = new Date('2026-07-21T15:00:00Z');
/** Dia civil de ontem em São Paulo — data da resolução válida. */
const ONTEM_ISO = '2026-07-20';

const ID_RNC = 'rnc-1';
const ROTA_DETALHE = `/rnc/${ID_RNC}`;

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

type Setor = { id: string; nome: string; ativo: boolean };

function usuario(dados: Partial<Usuario> & Pick<Usuario, 'id' | 'username'>): Usuario {
  return {
    nome: 'Fulano de Tal',
    papel: Papel.COMUM,
    setorId: 's-manutencao',
    senhaHash: HASH_ARMAZENADO,
    ativo: true,
    precisaTrocarSenha: false,
    ultimoLoginEm: null,
    ...dados,
  };
}

/** O RGQ que designa e redesigna (§5.5). */
const RGQ = usuario({
  id: 'u-rgq',
  username: 'cqualidade',
  nome: 'Carla Nunes',
  papel: Papel.RGQ,
  setorId: 's-qualidade',
});

/** A pessoa designada — quem preenche e assina a seção 2 (§5.6). */
const RESPONSAVEL = usuario({
  id: 'u-maria',
  username: 'msouza',
  nome: 'Maria Souza',
  setorId: 's-manutencao',
});

/** Um comum qualquer, que não é o responsável de nada. */
const OUTRO_COMUM = usuario({
  id: 'u-joao',
  username: 'jsilva',
  nome: 'João da Silva',
  setorId: 's-producao',
});

/** Líder de setor — §6: "só ganha visibilidade". */
const LIDER = usuario({
  id: 'u-lider',
  username: 'mlima',
  nome: 'Marta Lima',
  papel: Papel.LIDER_SETOR,
  setorId: 's-producao',
});

/** Candidato que foi inativado (E3) depois de o modal já ter sido montado. */
const INATIVO = usuario({
  id: 'u-inativo',
  username: 'pinativo',
  nome: 'Pedro Inativo',
  ativo: false,
  setorId: 's-manutencao',
});

const SETOR_ATIVO: Setor = { id: 's-manutencao', nome: 'Manutenção', ativo: true };
const SETOR_INATIVO: Setor = { id: 's-desativado', nome: 'Expedição', ativo: false };

const usuarios = new Map<string, Usuario>();
const setores = new Map<string, Setor>();

/** A RNC como `obterRnc` a devolve — só o que as actions leem dela. */
type RncNoBanco = {
  id: string;
  numero: string;
  status: StatusRnc;
  responsavelId: string | null;
  /**
   * O responsável **vigente**, como `obterRnc` já o traz (`select` com `nome` e
   * `username`). É daqui que sai o "antes" do log de redesignação (T8.1): o
   * documento guarda só a designação atual, então o nome de quem estava antes
   * só existe na trilha.
   */
  responsavel: { nome: string; username: string } | null;
};

function rncNoBanco(dados: Partial<RncNoBanco> = {}): RncNoBanco {
  const responsavelId = 'responsavelId' in dados ? (dados.responsavelId ?? null) : null;
  const pessoa = responsavelId === null ? null : (usuarios.get(responsavelId) ?? null);

  return {
    id: ID_RNC,
    numero: '0007/2026',
    status: StatusRnc.ABERTA,
    responsavelId,
    // Derivado do próprio `responsavelId` para que todo caso existente continue
    // chamando `comRnc({ responsavelId })` sem repetir a relação à mão.
    responsavel: pessoa === null ? null : { nome: pessoa.nome, username: pessoa.username },
    ...dados,
  };
}

/** Põe a RNC no banco falso — sempre DEPOIS de `autenticarComo`. */
function comRnc(dados: Partial<RncNoBanco> = {}): RncNoBanco {
  const rnc = rncNoBanco(dados);
  rncDb.findFirst.mockResolvedValue(rnc);
  return rnc;
}

/** Entrada válida da designação; cada caso altera só o que está testando. */
function entradaDesignacao(extra: Record<string, unknown> = {}) {
  return {
    rncId: ID_RNC,
    responsavelId: RESPONSAVEL.id,
    responsavelSetorId: SETOR_ATIVO.id,
    ...extra,
  };
}

/** Entrada válida da tratativa; cada caso altera só o que está testando. */
function entradaTratativa(extra: Record<string, unknown> = {}) {
  return {
    rncId: ID_RNC,
    disposicoes: [Disposicao.CORRECAO],
    descricaoDisposicao: 'Peça retrabalhada e reinspecionada no setor.',
    dataResolucao: ONTEM_ISO,
    senha: SENHA_CORRETA,
    ...extra,
  };
}

function semear(): void {
  usuarios.clear();
  setores.clear();
  for (const pessoa of [RGQ, RESPONSAVEL, OUTRO_COMUM, LIDER, INATIVO]) {
    usuarios.set(pessoa.id, pessoa);
  }
  for (const setor of [
    SETOR_ATIVO,
    SETOR_INATIVO,
    { id: 's-producao', nome: 'Produção', ativo: true },
    { id: 's-qualidade', nome: 'Gestão da Qualidade', ativo: true },
  ]) {
    setores.set(setor.id, setor);
  }
}

/**
 * Liga o banco falso.
 *
 * `findUnique` e `findFirst` recebem a MESMA implementação, despachando pelo
 * formato do `where` (regra do reference doc): a sessão busca usuário por `id`,
 * o login por `username`, e a action reconfere o candidato por `id`. Um
 * `mockResolvedValue` único devolveria a mesma linha para todos e mascararia
 * justamente os casos de responsável/setor inativo.
 */
function ligarBanco(): void {
  const buscarUsuario = async (argumento: unknown) => {
    const where =
      (argumento as { where?: { id?: unknown; username?: unknown } } | undefined)?.where ??
      {};

    if (typeof where.id === 'string') return usuarios.get(where.id) ?? null;
    if (typeof where.username === 'string') {
      const alvo = where.username;
      return [...usuarios.values()].find((pessoa) => pessoa.username === alvo) ?? null;
    }
    return null;
  };

  const buscarSetor = async (argumento: unknown) => {
    const where = (argumento as { where?: { id?: unknown } } | undefined)?.where ?? {};
    return typeof where.id === 'string' ? (setores.get(where.id) ?? null) : null;
  };

  usuarioDb.findUnique.mockImplementation(buscarUsuario);
  usuarioDb.findFirst.mockImplementation(buscarUsuario);
  usuarioDb.update.mockImplementation(async () => null);

  setorDb.findUnique.mockImplementation(buscarSetor);
  setorDb.findFirst.mockImplementation(buscarSetor);

  // Sem RNC visível por padrão: cada caso põe a sua com `comRnc`.
  rncDb.findFirst.mockResolvedValue(null);

  // A guarda otimista confirmou a escrita, por padrão.
  designarNoBancoMock.mockResolvedValue(true);
  registrarNoBancoMock.mockResolvedValue(true);
}

/** Primeiro argumento da primeira chamada de um mock, com guarda explícita. */
function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

/** Prova que o retorno é sucesso. */
function sucessoDe(resultado: unknown): void {
  const valor = resultado as { ok?: unknown };
  if (valor.ok !== true) {
    throw new Error(`esperava { ok: true }, recebido: ${JSON.stringify(resultado)}`);
  }
}

/** Prova que o retorno é falha e devolve a mensagem (não vazia). */
function mensagemDeFalha(resultado: unknown): string {
  const valor = resultado as { ok?: unknown; mensagem?: unknown };
  if (valor.ok !== false) {
    throw new Error(`esperava { ok: false }, recebido: ${JSON.stringify(resultado)}`);
  }
  if (typeof valor.mensagem !== 'string' || valor.mensagem.trim() === '') {
    throw new Error(
      `esperava mensagem de falha não vazia, recebido: ${JSON.stringify(resultado)}`,
    );
  }
  return valor.mensagem;
}

/** Autentica de verdade (grava o cookie pela própria action) e limpa o histórico. */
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
  // Só `Date` é falsificado: os timers reais continuam valendo, senão o `await`
  // das promessas dos mocks poderia ficar preso.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  // O rate limit é um `Map` de módulo: sem zerar, um teste contamina o próximo.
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

describe('designarResponsavel — autorização', () => {
  it('designa e move a RNC para em tratativa', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA });

    const resultado = await designarResponsavel(entradaDesignacao());

    sucessoDe(resultado);
    expect(designarNoBancoMock).toHaveBeenCalledTimes(1);

    const dados = primeiroArgumento<Record<string, unknown>>(designarNoBancoMock);

    // Argumentos, não só contagem. `statusEsperado` é o que faz a transição ser
    // `ABERTA → EM_TRATATIVA` e não outra coisa: ele sai do `rnc.status` já
    // autorizado, nunca do cliente. `statusDestino` desce junto desde T7.4 —
    // `@rnc/db` não nomeia mais o destino, ele vem do core.
    expect(dados).toMatchObject({
      rncId: ID_RNC,
      responsavelId: RESPONSAVEL.id,
      responsavelSetorId: SETOR_ATIVO.id,
      designadoPorId: RGQ.id,
      statusEsperado: StatusRnc.ABERTA,
      statusDestino: StatusRnc.EM_TRATATIVA,
    });
  });

  it('recusa o usuário comum', async () => {
    await autenticarComo(OUTRO_COMUM);
    comRnc({ status: StatusRnc.ABERTA });

    // Ancorado por TIPO: com um `rejects.toThrow()` solto, uma implementação que
    // validasse o Zod antes de autorizar satisfaria o teste com um `ZodError` e
    // a guarda de papel nunca seria provada.
    await expect(designarResponsavel(entradaDesignacao())).rejects.toThrow(
      ErroAutorizacao,
    );
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa o líder de setor', async () => {
    await autenticarComo(LIDER);
    comRnc({ status: StatusRnc.ABERTA });

    // §6 é literal: o líder "só ganha visibilidade". Ele enxerga a RNC do setor
    // dele — e é justamente por enxergar que precisa ser barrado aqui: a tela
    // não lhe mostra o botão, mas server action é endpoint HTTP.
    await expect(designarResponsavel(entradaDesignacao())).rejects.toThrow(
      ErroAutorizacao,
    );
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa designar RNC que não está aberta', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO, responsavelId: RESPONSAVEL.id });

    const resultado = await designarResponsavel(entradaDesignacao());

    // Estado errado é resposta de formulário, não falha de permissão: o RGQ pode
    // designar, só não a partir daqui. Designar uma RNC que já está aguardando
    // verificação apagaria a tratativa assinada da fila do próprio RGQ.
    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa designar RNC encerrada', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ENCERRADA_EFICAZ, responsavelId: RESPONSAVEL.id });

    const resultado = await designarResponsavel(entradaDesignacao());

    // Estado terminal não aceita ação de ninguém, nem do RGQ (§3, sem
    // reabertura). Designar aqui ressuscitaria um documento encerrado.
    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa sem sessão', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    await expect(designarResponsavel(entradaDesignacao())).rejects.toThrow(
      ErroNaoAutenticado,
    );
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa RNC invisível ou inexistente', async () => {
    await autenticarComo(RGQ);
    // `obterRnc` devolve `null` para "não existe" e para "não é visível", sem
    // distinguir os dois — a mesma política do detalhe (§5.2).
    rncDb.findFirst.mockResolvedValue(null);

    const resultado = await designarResponsavel(entradaDesignacao());

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('grava quem designou a partir da sessão, ignorando o cliente', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA });

    await designarResponsavel(
      entradaDesignacao({ designadoPorId: 'u-forjado', status: StatusRnc.ENCERRADA_EFICAZ }),
    );

    const dados = primeiroArgumento<Record<string, unknown>>(designarNoBancoMock);

    // "Quem trocou, quando e para quem" (§5.5) vem do servidor. Aceitar
    // `designadoPorId` do cliente deixaria o log de T8.1 nascer mentindo, e o
    // `status` forjado é a chamada direta que encerraria a RNC sem verificação.
    expect(dados.designadoPorId).toBe(RGQ.id);
    expect(JSON.stringify(dados)).not.toContain('u-forjado');
    expect(dados.status).toBeUndefined();
  });

  it('recusa responsável inativo', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA });

    const resultado = await designarResponsavel(
      entradaDesignacao({ responsavelId: INATIVO.id }),
    );

    // A lista do modal foi montada antes e pode ter envelhecido: o RGQ inativou
    // a pessoa noutra aba (E3). Designar um inativo poria a RNC numa fila que
    // ninguém mais abre — `lerSessao()` devolve `null` para quem foi inativado.
    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa setor inativo', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA });

    const resultado = await designarResponsavel(
      entradaDesignacao({ responsavelSetorId: SETOR_INATIVO.id }),
    );

    // Mesma razão do caso anterior, e uma a mais: o setor do responsável é o que
    // dá visibilidade ao líder (§5.2). Um setor inativo vincularia a RNC a uma
    // estrutura que não existe mais.
    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('não confirma quando o estado mudou entre ler e gravar', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA });
    // `count === 0` na guarda otimista: outro RGQ designou primeiro, ou a RNC
    // foi cancelada entre a leitura e a escrita.
    designarNoBancoMock.mockResolvedValue(false);

    const resultado = await designarResponsavel(entradaDesignacao());

    // `false` da camada de dados NUNCA pode virar sucesso silencioso: o RGQ
    // fecharia o modal achando que designou, e a RNC continuaria na fila.
    expect(mensagemDeFalha(resultado)).not.toBe('');
  });

  it('revalida a lista e o detalhe', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA });

    await designarResponsavel(entradaDesignacao());

    // As duas telas mudam: a lista ganha responsável e status novos, e o detalhe
    // troca os botões de ação. Sem revalidar, o RGQ volta para uma página em
    // cache que ainda mostra "Designar responsável".
    expect(revalidatePathMock).toHaveBeenCalledWith('/rnc');
    expect(revalidatePathMock).toHaveBeenCalledWith(ROTA_DETALHE);
  });

  it('o destino gravado vem da máquina de estados', async () => {
    await autenticarComo(RGQ);
    const rnc = comRnc({ status: StatusRnc.ABERTA });

    await designarResponsavel(entradaDesignacao());

    const dados = primeiroArgumento<Record<string, unknown>>(designarNoBancoMock);

    // O esperado sai da PRÓPRIA máquina de estados, e não de um literal escrito
    // aqui: é a mesma chamada que a action faz — mesma ação, mesmo contexto
    // (papel da sessão, status lido do banco, `ehResponsavel`). T7.4 existe para
    // que este valor tenha uma fonte só; um `EM_TRATATIVA` literal na action (ou
    // dentro de `@rnc/db`, como era até E6) passaria em qualquer asserção
    // escrita à mão e continuaria sendo a segunda fonte.
    expect(dados.statusDestino).toBe(
      transicao(AcaoTransicao.DESIGNAR, {
        papel: RGQ.papel,
        status: rnc.status,
        ehResponsavel: false,
      }),
    );

    // Não vacuosidade: o destino é um estado DIFERENTE da origem, e é o da
    // designação. Sem estas duas linhas, uma `transicao` que devolvesse o
    // próprio status recebido (ou qualquer coisa constante) satisfaria a
    // igualdade acima dos dois lados ao mesmo tempo.
    expect(dados.statusDestino).toBe(StatusRnc.EM_TRATATIVA);
    expect(dados.statusDestino).not.toBe(rnc.status);
  });
});

describe('designarResponsavel — redesignação', () => {
  it('redesigna durante a tratativa mantendo o estado', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });

    const resultado = await designarResponsavel(
      entradaDesignacao({
        responsavelId: OUTRO_COMUM.id,
        responsavelSetorId: 's-producao',
      }),
    );

    sucessoDe(resultado);

    const dados = primeiroArgumento<Record<string, unknown>>(designarNoBancoMock);

    // §5.5: "enquanto o RNC estiver em EM_TRATATIVA, qualquer RGQ pode
    // redesignar". A mesma action, com o estado de origem diferente — e o
    // `statusEsperado` é o que impede a redesignação de gravar sobre uma RNC que
    // já saiu da tratativa.
    expect(dados).toMatchObject({
      responsavelId: OUTRO_COMUM.id,
      responsavelSetorId: 's-producao',
      statusEsperado: StatusRnc.EM_TRATATIVA,
      // Origem e destino iguais, e vindos de lugares diferentes: a origem do
      // `rnc.status` lido, o destino de `transicao(REDESIGNAR, …)`. Um destino
      // derivado da origem passaria aqui e erraria na designação a partir de
      // `ABERTA` — que é o caso anterior.
      statusDestino: StatusRnc.EM_TRATATIVA,
    });
  });

  it('a redesignação renova o carimbo de designação', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });

    await designarResponsavel(entradaDesignacao({ responsavelId: OUTRO_COMUM.id }));

    const dados = primeiroArgumento<Record<string, unknown>>(designarNoBancoMock);

    // `designadoEm` é o carimbo de referência de "Parado há" em `EM_TRATATIVA`
    // (E5 · T5.2). Renová-lo reinicia o relógio: quem acabou de receber a RNC
    // não nasce com o atraso de quem estava antes. Preservar o carimbo antigo
    // faria a fila cobrar a pessoa errada.
    expect(dados.designadoEm).toBeInstanceOf(Date);
    expect(dados.designadoEm).toEqual(AGORA);
    // E quem trocou é o RGQ da sessão — o histórico das designações anteriores é
    // o `LogAuditoria` (T8.1); a linha guarda a designação vigente.
    expect(dados.designadoPorId).toBe(RGQ.id);
  });
});

describe('registrarTratativa — quem pode preencher', () => {
  it('o responsável designado grava e move para aguardando verificação', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarTratativa(entradaTratativa());

    sucessoDe(resultado);
    expect(registrarNoBancoMock).toHaveBeenCalledTimes(1);

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);
    expect(dados).toMatchObject({
      rncId: ID_RNC,
      responsavelId: RESPONSAVEL.id,
      disposicoes: [Disposicao.CORRECAO],
      descricaoDisposicao: 'Peça retrabalhada e reinspecionada no setor.',
      // T7.4: os dois literais que estavam dentro de `@rnc/db` viraram
      // parâmetros. A origem vem do `rnc.status` autorizado; o destino, de
      // `transicao(TRATAR, …)`.
      statusEsperado: StatusRnc.EM_TRATATIVA,
      statusDestino: StatusRnc.AGUARDANDO_VERIFICACAO,
    });

    // A senha verificada é a que veio no envio — com o `verify` mockado
    // devolvendo `true` para qualquer entrada, uma action que mandasse outra
    // string para `confirmarAssinatura` passaria em todos os demais casos.
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, SENHA_CORRETA);
  });

  it('recusa quem não é o responsável designado', async () => {
    await autenticarComo(OUTRO_COMUM);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    // Guarda de servidor de T6.4: a tela nem oferece o botão a quem não é o
    // designado, mas a rota `/rnc/[id]/tratativa` e a action são alcançáveis
    // direto. Assinar a seção 2 de outra pessoa é falsificação de assinatura
    // eletrônica (§4).
    await expect(registrarTratativa(entradaTratativa())).rejects.toThrow(ErroAutorizacao);
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa o RGQ que não é o responsável', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    // O RGQ redesigna, não trata (§6 + `estado/acoes.ts`): `podeExecutar(TRATAR)`
    // autoriza pela PESSOA, não pelo papel. Sem este caso, um
    // `exigirPapelNaSessao` frouxo deixaria o perfil administrativo assinar
    // tratativa alheia.
    await expect(registrarTratativa(entradaTratativa())).rejects.toThrow(ErroAutorizacao);
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('aceita o RGQ quando ele é o responsável designado', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RGQ.id });
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarTratativa(entradaTratativa());

    // Par obrigatório do caso anterior: o sistema permite designar um RGQ (§11,
    // premissa 3 — e o grupo `MINHA_TRATATIVA` do RGQ em E5 depende disso).
    // Barrar por papel quebraria esse caminho inteiro.
    sucessoDe(resultado);
    expect(registrarNoBancoMock).toHaveBeenCalledTimes(1);
  });

  it('recusa preencher RNC que não está em tratativa', async () => {
    await autenticarComo(RESPONSAVEL);
    // Responsável correto, estado errado: é o que isola a guarda de ESTADO da
    // guarda de pessoa.
    comRnc({ status: StatusRnc.ABERTA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarTratativa(entradaTratativa());

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa sem sessão', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
    verifyMock.mockResolvedValue(true);

    await expect(registrarTratativa(entradaTratativa())).rejects.toThrow(
      ErroNaoAutenticado,
    );
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });
});

describe('registrarTratativa — validação e assinatura', () => {
  it('revalida a entrada no servidor mesmo com o cliente satisfeito', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarTratativa(
      entradaTratativa({ descricaoDisposicao: '' }),
    );

    // A mensagem tem que apontar o CAMPO. Um texto genérico para tudo passaria
    // aqui e no caso da senha errada com a mesma string, e a pessoa não saberia
    // o que corrigir.
    expect(mensagemDeFalha(resultado)).toMatch(/descri/i);
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('não gasta verificação de senha quando a validação falha', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    await registrarTratativa(entradaTratativa({ descricaoDisposicao: '   ' }));

    // Argon2id é caro por projeto E consome uma tentativa do rate limit
    // (5/15min). Assinar antes de validar faria um formulário mal preenchido
    // aproximar a pessoa de um bloqueio de 15 minutos.
    expect(verifyMock).not.toHaveBeenCalled();
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('devolve a mensagem de senha incorreta sem gravar', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(false);

    const resultado = await registrarTratativa(entradaTratativa({ senha: 'senha-errada' }));

    // A mensagem volta em `{ ok: false }` em vez de lançar: o Next redige
    // mensagens de erro lançadas por server action em produção, e a pessoa veria
    // um texto genérico no lugar de "Senha incorreta". Quem lança para o
    // `ModalAssinatura` é o formulário, com esta mensagem.
    expect(mensagemDeFalha(resultado)).toMatch(/senha/i);
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, 'senha-errada');
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('usa o instante da assinatura como data da assinatura do responsável', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });

    // O relógio anda DENTRO da verificação da senha. Com um relógio parado,
    // `assinadoResponsavelEm` lido no começo da action e o carimbo devolvido por
    // `confirmarAssinatura` seriam indistinguíveis — que é justamente o defeito
    // que este caso existe para pegar (dois instantes distintos em produção).
    const AVANCO_MS = 5000;
    const INSTANTE_DA_ASSINATURA = new Date(AGORA.getTime() + AVANCO_MS);
    verifyMock.mockImplementation(async () => {
      vi.setSystemTime(INSTANTE_DA_ASSINATURA);
      return true;
    });

    await registrarTratativa(entradaTratativa());

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);
    const assinadoEm = dados.assinadoResponsavelEm;

    expect(assinadoEm).toBeInstanceOf(Date);
    // Comparação estrita (`toBe` sobre o instante): o valor gravado é o do
    // carimbo — lido DEPOIS da senha conferida —, não uma segunda leitura do
    // relógio feita antes.
    expect((assinadoEm as Date).getTime()).toBe(INSTANTE_DA_ASSINATURA.getTime());
    expect((assinadoEm as Date).getTime()).not.toBe(AGORA.getTime());
  });

  it('converte a data da resolução para o instante ancorado', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    await registrarTratativa(entradaTratativa({ dataResolucao: ONTEM_ISO }));

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);

    // Meio-dia UTC: o dia civil sobrevive a qualquer fuso do Brasil. Um
    // `new Date('2026-07-20')` cru gravaria 21:00 do dia 19 em São Paulo, e a
    // data da resolução sairia um dia antes no FOR 004 impresso.
    expect(dados.dataResolucao).toBeInstanceOf(Date);
    expect((dados.dataResolucao as Date).toISOString()).toBe('2026-07-20T12:00:00.000Z');
  });

  it('descarta o texto de "Outro" quando a marcação não o inclui', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    await registrarTratativa(
      entradaTratativa({
        disposicoes: [Disposicao.CORRECAO],
        disposicaoOutro: 'resíduo do campo escondido',
      }),
    );

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);

    // Resíduo de campo escondido: a tela some com o campo quando `OUTRO` é
    // desmarcado, mas o valor digitado antes continua no estado do formulário.
    expect(dados.disposicaoOutro).toBeUndefined();
    expect(JSON.stringify(dados)).not.toContain('resíduo do campo escondido');
  });

  it('a senha em claro não chega à camada de dados', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    await registrarTratativa(entradaTratativa());

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);

    // A carga é montada campo a campo, nunca `{ ...entrada }`: com T8.1 o
    // detalhe da ação vai para o `LogAuditoria` em jsonb, e uma senha em claro
    // gravada num log append-only não tem como ser removida depois.
    expect(dados.senha).toBeUndefined();
    expect(JSON.stringify(dados)).not.toContain(SENHA_CORRETA);
  });

  it('não confirma quando o responsável mudou entre ler e gravar', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);
    // `count === 0`: o RGQ redesignou enquanto esta pessoa preenchia o
    // formulário, e o `where` da escrita não casou mais.
    registrarNoBancoMock.mockResolvedValue(false);

    const resultado = await registrarTratativa(entradaTratativa());

    // Sucesso silencioso aqui seria o pior desfecho possível: a pessoa veria a
    // tratativa como enviada, e o novo responsável receberia uma RNC que o
    // sistema diz estar tratada por outro.
    expect(mensagemDeFalha(resultado)).not.toBe('');
  });

  it('revalida a lista e o detalhe', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    await registrarTratativa(entradaTratativa());

    // A RNC sai da fila do responsável e entra na do RGQ (§5.3): as duas telas
    // precisam refletir isso sem esperar o cache expirar.
    expect(revalidatePathMock).toHaveBeenCalledWith('/rnc');
    expect(revalidatePathMock).toHaveBeenCalledWith(ROTA_DETALHE);
  });
});

/**
 * Log de auditoria da tratativa (E8 · T8.1).
 *
 * §9 lista "designação", "redesignação" e "cada assinatura". As duas primeiras
 * são a **mesma** action — a ação de log deriva de `acaoDeDesignacao`, que já
 * existe e já distingue as duas pelo estado de origem.
 *
 * A decisão que este bloco cobra: **nome junto do id**. A reconferência de
 * responsável e de setor passou a devolver também o nome (`usuarioEstaAtivo` /
 * `setorEstaAtivo`), justamente para o detalhe do log ficar legível sem join —
 * é a mesma razão pela qual o carimbo de assinatura copia `nome`/`username`
 * (§2: usuário é inativado, nunca excluído).
 */
describe('auditoria da designação e da tratativa', () => {
  it('a designação registra RNC_DESIGNADA com o nome do novo responsável', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA, responsavelId: null });

    await designarResponsavel({
      rncId: ID_RNC,
      responsavelId: RESPONSAVEL.id,
      responsavelSetorId: SETOR_ATIVO.id,
    });

    const dados = primeiroArgumento<Record<string, unknown>>(designarNoBancoMock);
    const auditoria = dados.auditoria as Record<string, unknown>;

    expect(auditoria.acao).toBe(AcaoAuditoria.RNC_DESIGNADA);
    // Quem designou vem da SESSÃO, como `designadoPorId`.
    expect(auditoria.usuarioId).toBe(RGQ.id);
    expect(auditoria.ip).toBe('10.0.0.7');

    const serializado = JSON.stringify(auditoria.detalhe);
    // O **nome**, não só o id: sem ele a linha do tempo diria "designada para
    // u-maria", e o histórico precisa ser legível anos depois sem consultar um
    // cadastro que pode ter mudado.
    expect(serializado).toContain(RESPONSAVEL.nome);
    expect(serializado).toContain(SETOR_ATIVO.nome);
  });

  it('a redesignação registra RNC_REDESIGNADA com o responsável anterior', async () => {
    await autenticarComo(RGQ);
    // Já em tratativa, com responsável — é o estado que faz `acaoDeDesignacao`
    // escolher a redesignação.
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });

    await designarResponsavel({
      rncId: ID_RNC,
      responsavelId: OUTRO_COMUM.id,
      responsavelSetorId: SETOR_ATIVO.id,
    });

    const dados = primeiroArgumento<Record<string, unknown>>(designarNoBancoMock);
    const auditoria = dados.auditoria as Record<string, unknown>;

    // A ação distingue os dois casos, e é a mesma distinção que já governa a
    // transição (`DESIGNAR` × `REDESIGNAR`): duas fontes seriam uma a mais.
    expect(auditoria.acao).toBe(AcaoAuditoria.RNC_REDESIGNADA);

    const serializado = JSON.stringify(auditoria.detalhe);
    // Antes e depois preenchidos. `designadoPorId`/`designadoEm` guardam só a
    // designação **vigente**: o histórico das anteriores existe apenas aqui —
    // é a resposta a "quem estava com isso antes?" (§5.5).
    expect(serializado).toContain(RESPONSAVEL.nome);
    expect(serializado).toContain(OUTRO_COMUM.nome);
  });

  it('a designação recusada não registra nada', async () => {
    await autenticarComo(RGQ);
    // Estado que não designa: `AGUARDANDO_VERIFICACAO`.
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO, responsavelId: RESPONSAVEL.id });

    const resultado = await designarResponsavel({
      rncId: ID_RNC,
      responsavelId: OUTRO_COMUM.id,
      responsavelSetorId: SETOR_ATIVO.id,
    });

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(designarNoBancoMock).not.toHaveBeenCalled();
  });

  it('a tratativa registra TRATATIVA_REGISTRADA sem a senha', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    await registrarTratativa(entradaTratativa());

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);
    const auditoria = dados.auditoria as Record<string, unknown>;

    expect(auditoria.acao).toBe(AcaoAuditoria.TRATATIVA_REGISTRADA);
    // Quem assinou a seção 2 é a pessoa designada (§4 — a assinatura é pessoal).
    expect(auditoria.usuarioId).toBe(RESPONSAVEL.id);

    // A carga é montada campo a campo, nunca `{ ...entrada }`: com o log em
    // jsonb append-only, uma senha em claro gravada aqui não teria como sair.
    expect(JSON.stringify(auditoria)).not.toContain(SENHA_CORRETA);
  });

  it('a tratativa recusada por senha não registra nada', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(false);

    const resultado = await registrarTratativa(entradaTratativa({ senha: 'errada' }));

    expect(mensagemDeFalha(resultado)).toMatch(/senha/i);
    // Recusa de senha é falha esperada, não ação de §9.
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });
});
