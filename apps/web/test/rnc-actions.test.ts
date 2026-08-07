import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { AcaoAuditoria, MAX_CRIACAO, Papel, TipoNaoConformidade } from '@rnc/core';
import { criarRnc, prisma } from '@rnc/db';
import { verify } from '@node-rs/argon2';
import { revalidatePath } from 'next/cache';

import { entrar } from '@/app/actions/autenticacao';
import { abrirRnc } from '@/app/actions/rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { chaveCriacao, limparTudo, registrarFalha } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD da server action de abertura de RNC (@rnc/web,
 * app/actions/rnc) — E4 · T4.2 e T4.3.
 *
 * Montagem igual à de E3: mock central do Prisma, Argon2 mockado, `next/headers`
 * com armazém de cookies falso, `next/cache` mockado (a action revalida rota) e
 * a sessão aberta pela **própria** `entrar` — então o cookie é um token
 * realmente assinado e `lerSessao()` o valida como em produção. `criarRnc` é uma
 * `vi.fn()` no mock de `@rnc/db`: a numeração transacional tem cobertura
 * própria em `packages/db/test/rnc.test.ts`, e aqui o que importa é **o que a
 * action manda gravar**.
 *
 * O relógio é congelado (`toFake: ['Date']`) para que "hoje" seja sempre
 * 21/07/2026 em São Paulo — sem isso os casos de data do ocorrido dependeriam
 * do dia em que a suíte roda.
 *
 * Invariantes que os casos protegem:
 *
 * - **Abrir RNC é a ÚNICA ação sem guarda de papel** (matriz §6: "qualquer
 *   usuário ativo"). Comum e líder de setor abrem igual ao RGQ.
 * - **Emitente e setor vêm da SESSÃO**, nunca do cliente — senão qualquer um
 *   abriria RNC em nome de outra pessoa.
 * - **Valida ANTES de assinar**: Argon2id é caro por projeto e consome uma
 *   tentativa do rate limit (5/15min). Recusar por descrição vazia depois de
 *   gastar uma tentativa de assinatura seria punir erro de formulário.
 * - **Data de abertura e assinatura recebem o MESMO instante.**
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
    // A criação transacional é testada em @rnc/db; aqui só se observa o que a
    // action manda gravar.
    criarRnc: vi.fn(),
  };
});

type DelegateMock = {
  findUnique: Mock;
  findFirst: Mock;
  create: Mock;
  update: Mock;
  count: Mock;
};

const usuarioDb = prisma.usuario as unknown as DelegateMock;
const criarRncMock = criarRnc as unknown as Mock;
const verifyMock = verify as unknown as Mock;
const revalidatePathMock = revalidatePath as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado';

/** Instante congelado: 21/07/2026 12:00 em São Paulo (15:00 UTC). */
const AGORA = new Date('2026-07-21T15:00:00Z');
/** "Hoje" civil em São Paulo no instante congelado. */
const HOJE_ISO = '2026-07-21';
const ONTEM_ISO = '2026-07-20';
const AMANHA_ISO = '2026-07-22';

const RESULTADO_CRIACAO = { id: 'rnc-1', numero: '0001/2026' };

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

const EMITENTE: Usuario = {
  id: 'u-comum',
  username: 'jsilva',
  nome: 'João da Silva',
  papel: Papel.COMUM,
  setorId: 's-producao',
  senhaHash: HASH_ARMAZENADO,
  ativo: true,
  precisaTrocarSenha: false,
  ultimoLoginEm: null,
};

const usuarios = new Map<string, Usuario>();

function registrar(dados: Partial<Usuario> = {}): Usuario {
  const usuario: Usuario = { ...EMITENTE, ...dados };
  usuarios.set(usuario.id, usuario);
  return usuario;
}

/** Entrada válida da abertura; cada caso altera só o que está testando. */
function entradaValida(extra: Record<string, unknown> = {}) {
  return {
    dataOcorrido: ONTEM_ISO,
    tipos: [TipoNaoConformidade.PRODUTO_SERVICO],
    descricao: 'A peça saiu da linha com a solda fora da especificação.',
    senha: 'senha-correta',
    ...extra,
  };
}

function ligarBanco(): void {
  usuarioDb.findUnique.mockImplementation(async (argumento: unknown) => {
    const where =
      (argumento as { where?: { id?: unknown; username?: unknown } } | undefined)?.where ??
      {};

    if (typeof where.id === 'string') {
      return usuarios.get(where.id) ?? null;
    }
    if (typeof where.username === 'string') {
      const alvo = where.username;
      return [...usuarios.values()].find((usuario) => usuario.username === alvo) ?? null;
    }
    return null;
  });

  usuarioDb.update.mockImplementation(async () => EMITENTE);
  criarRncMock.mockResolvedValue(RESULTADO_CRIACAO);
}

/** Primeiro argumento da primeira chamada de um mock, com guarda explícita. */
function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

/** Prova que o retorno é sucesso e devolve o par (id, numero). */
function sucessoDe(resultado: unknown): { id: string; numero: string } {
  const valor = resultado as { ok?: unknown; id?: unknown; numero?: unknown };
  if (valor.ok !== true) {
    throw new Error(`esperava { ok: true }, recebido: ${JSON.stringify(resultado)}`);
  }
  if (typeof valor.id !== 'string' || typeof valor.numero !== 'string') {
    throw new Error(`esperava id e numero no sucesso: ${JSON.stringify(resultado)}`);
  }
  return { id: valor.id, numero: valor.numero };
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
async function autenticarComo(dados: Partial<Usuario> = {}): Promise<Usuario> {
  const usuario = registrar(dados);
  verifyMock.mockResolvedValue(true);

  const resultado = await entrar({ username: usuario.username, senha: 'senha-correta' });
  expect(resultado).toMatchObject({ ok: true });

  vi.clearAllMocks();
  criarRncMock.mockResolvedValue(RESULTADO_CRIACAO);
  return usuario;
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
  usuarios.clear();
  ligarBanco();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('abrirRnc — quem pode abrir', () => {
  it('abre o RNC e devolve o número gerado', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    const resultado = await abrirRnc(entradaValida());

    expect(sucessoDe(resultado)).toEqual(RESULTADO_CRIACAO);
    expect(criarRncMock).toHaveBeenCalledTimes(1);

    // Argumentos, não só contagem: com `verify` mockado devolvendo `true` para
    // qualquer entrada, uma action que mandasse a string errada para
    // `confirmarAssinatura` (a descrição, uma senha fixa) passaria em todos os
    // casos deste arquivo.
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, 'senha-correta');
  });

  it('qualquer usuário ativo abre RNC', async () => {
    await autenticarComo({ papel: Papel.COMUM });
    verifyMock.mockResolvedValue(true);

    const resultado = await abrirRnc(entradaValida());

    // Matriz §6: "Abrir RNC — qualquer usuário ativo — sem estado exigido". É a
    // ÚNICA ação do sistema sem guarda de papel. Um `exigirPapelNaSessao`
    // acrescentado por engano aqui fecharia a porta de entrada do processo para
    // o chão de fábrica inteiro.
    expect(sucessoDe(resultado)).toEqual(RESULTADO_CRIACAO);
  });

  it('líder de setor também abre RNC', async () => {
    await autenticarComo({ papel: Papel.LIDER_SETOR });
    verifyMock.mockResolvedValue(true);

    const resultado = await abrirRnc(entradaValida());

    expect(sucessoDe(resultado)).toEqual(RESULTADO_CRIACAO);
  });

  it('recusa sem sessão', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
    verifyMock.mockResolvedValue(true);

    // Ancorado por TIPO: com um `rejects.toThrow()` solto, uma implementação que
    // validasse o Zod antes de `exigirSessao()` satisfaria o teste com um
    // `ZodError` e a guarda de sessão nunca seria provada.
    await expect(abrirRnc(entradaValida())).rejects.toThrow(ErroNaoAutenticado);
    expect(criarRncMock).not.toHaveBeenCalled();
  });

  it('grava o emitente e o setor a partir da sessão, ignorando o que veio do cliente', async () => {
    const sessao = await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(
      entradaValida({
        emitenteId: 'u-outra-pessoa',
        emitenteSetorId: 's-setor-forjado',
      }),
    );

    const dados = primeiroArgumento<Record<string, unknown>>(criarRncMock);
    // Aceitar emitente vindo do cliente deixaria qualquer um abrir RNC em nome
    // de outra pessoa — e a RNC é assinada eletronicamente (§4).
    expect(dados.emitenteId).toBe(sessao.id);
    expect(dados.emitenteSetorId).toBe(sessao.setorId);

    // E a senha em claro não acompanha a carga para a camada de dados: com T8.1
    // o detalhe da ação vai para o `LogAuditoria` em jsonb. Uma action que
    // espalhasse a entrada (`{ ...entrada, emitenteId }`) levaria a senha junto.
    expect(dados.senha).toBeUndefined();
  });
});

describe('abrirRnc — validação no servidor', () => {
  it('revalida a entrada no servidor mesmo com o cliente satisfeito', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    const resultado = await abrirRnc(entradaValida({ descricao: '' }));

    // A mensagem tem que apontar o CAMPO. Devolver um texto genérico para tudo
    // passaria neste caso e no da senha errada com a mesma string, e a pessoa
    // não saberia o que corrigir.
    expect(mensagemDeFalha(resultado)).toMatch(/descri/i);
    expect(criarRncMock).not.toHaveBeenCalled();
  });

  it('recusa data do ocorrido futura no servidor', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    const resultado = await abrirRnc(entradaValida({ dataOcorrido: AMANHA_ISO }));

    // Escopo §5.4: "não pode ser futura nem posterior à abertura". A tela põe
    // `max` no campo, mas `max` de `<input type="date">` não impede envio
    // programático — quem decide é o servidor.
    expect(mensagemDeFalha(resultado)).toMatch(/data/i);
    expect(criarRncMock).not.toHaveBeenCalled();
  });

  it('não gasta verificação de senha quando a validação falha', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(entradaValida({ descricao: '   ' }));

    // Argon2id é caro por projeto E consome uma tentativa do rate limit
    // (5/15min). Assinar antes de validar faria um formulário mal preenchido
    // aproximar a pessoa de um bloqueio de 15 minutos.
    expect(verifyMock).not.toHaveBeenCalled();
    expect(criarRncMock).not.toHaveBeenCalled();
  });

  it('devolve a mensagem de senha incorreta sem criar o RNC', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(false);

    const resultado = await abrirRnc(entradaValida({ senha: 'senha-errada' }));

    // A mensagem volta em `{ ok: false }` em vez de lançar: o Next redige
    // mensagens de erro lançadas por server action em produção, e a pessoa veria
    // um texto genérico no lugar de "Senha incorreta". Quem lança para o
    // ModalAssinatura é o formulário, com esta mensagem.
    //
    // O conteúdo é ancorado porque é o ponto da decisão: uma mensagem genérica
    // igual à de validação satisfaria um `not.toBe('')` e apagaria justamente a
    // informação que faz o modal ser útil.
    expect(mensagemDeFalha(resultado)).toMatch(/senha/i);
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, 'senha-errada');
    expect(criarRncMock).not.toHaveBeenCalled();
  });
});

describe('abrirRnc — o que é gravado', () => {
  it('converte a data do ocorrido para o instante ancorado antes de gravar', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(entradaValida({ dataOcorrido: ONTEM_ISO }));

    const dados = primeiroArgumento<Record<string, unknown>>(criarRncMock);
    // Meio-dia UTC: o dia civil sobrevive a qualquer fuso do Brasil. Um
    // `new Date('2026-07-20')` cru gravaria 21:00 do dia 19 em São Paulo.
    expect(dados.dataOcorrido).toBeInstanceOf(Date);
    expect((dados.dataOcorrido as Date).toISOString()).toBe('2026-07-20T12:00:00.000Z');
  });

  it('usa o instante da assinatura como data de abertura', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(entradaValida());

    const dados = primeiroArgumento<Record<string, unknown>>(criarRncMock);
    // Data de abertura, carimbo e `assinadoEmitenteEm` são o MESMO instante:
    // uma diferença de segundos apareceria como inconsistência no FOR 004
    // impresso (E9).
    expect(dados.dataAbertura).toEqual(AGORA);
    expect(dados.assinadoEmitenteEm).toEqual(AGORA);
    // Identidade de referência, não igualdade de valor: com o relógio congelado
    // duas leituras independentes de `new Date()` seriam `toEqual`, e o defeito
    // que este caso existe para pegar (dois instantes milissegundos apart em
    // produção) passaria batido. `toBe` obriga a reusar o carimbo.
    expect(dados.dataAbertura).toBe(dados.assinadoEmitenteEm);
  });

  it('descarta cliente/fornecedor quando o tipo não o exige', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(
      entradaValida({
        tipos: [TipoNaoConformidade.PRODUTO_SERVICO],
        terceiroEnvolvido: 'Fornecedor Qualquer Ltda',
      }),
    );

    const dados = primeiroArgumento<Record<string, unknown>>(criarRncMock);
    // Resíduo de campo escondido: a tela some com o campo quando nenhum tipo o
    // exige, mas o valor digitado antes continua no estado do formulário.
    expect(dados.terceiroEnvolvido).toBeUndefined();
  });

  it('revalida a rota da lista após abrir', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(entradaValida());

    // A RNC recém-aberta precisa aparecer na fila do RGQ (§5.4) sem esperar o
    // cache expirar.
    expect(revalidatePathMock).toHaveBeenCalledWith('/rnc');
  });
});

/**
 * Log de auditoria da abertura (E8 · T8.1).
 *
 * §9 lista "criação" e "cada assinatura" entre as ações registradas — e a
 * abertura é as duas ao mesmo tempo. O carimbo é montado **na action** (que
 * conhece a sessão e o IP) e desce até `criarRnc`, que o grava **dentro da
 * transação que já existia** por causa da numeração (T4.1). É lá que o `numero`
 * gerado é fundido ao detalhe: ele é a única informação do log que só nasce
 * depois do `create`.
 */
describe('abrirRnc — auditoria', () => {
  it('a abertura registra RNC_ABERTA com o emitente e os tipos', async () => {
    const usuario = await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(entradaValida());

    const dados = primeiroArgumento<Record<string, unknown>>(criarRncMock);
    const auditoria = dados.auditoria as Record<string, unknown>;

    expect(auditoria).toBeDefined();
    expect(auditoria.acao).toBe(AcaoAuditoria.RNC_ABERTA);
    // Quem abriu vem da SESSÃO, nunca do cliente: a RNC é assinada
    // eletronicamente (§4), e um emitente aceito de fora deixaria o log nascer
    // mentindo.
    expect(auditoria.usuarioId).toBe(usuario.id);
    expect(auditoria.ip).toBe('10.0.0.7');

    const detalhe = auditoria.detalhe as Record<string, unknown>;
    // O nome junto do id: a linha do tempo precisa continuar legível anos
    // depois, sem depender de join com um cadastro que pode ter sido inativado
    // (§2 — usuário nunca é excluído).
    expect(JSON.stringify(detalhe)).toContain(usuario.nome);
    expect(detalhe.tipos).toEqual([TipoNaoConformidade.PRODUTO_SERVICO]);

    // O que foi auditado é o que foi VALIDADO contra o "hoje" do servidor —
    // amarrar `HOJE_ISO` ao relógio congelado é o que impede este arquivo de
    // comparar dois literais dele mesmo quando alguém mudar `AGORA`.
    expect(dataIsoEmSaoPaulo(AGORA)).toBe(HOJE_ISO);
    expect(detalhe.dataOcorrido).toBe(ONTEM_ISO);
    expect(ONTEM_ISO < HOJE_ISO).toBe(true);
  });

  it('a abertura nunca leva a senha para o log', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    await abrirRnc(entradaValida({ senha: 'senha-secreta-do-emitente' }));

    const dados = primeiroArgumento<Record<string, unknown>>(criarRncMock);

    // A carga é montada campo a campo, nunca `{ ...entrada }`. Uma senha em
    // jsonb append-only não tem como ser removida depois: o trigger de
    // `log_auditoria_append_only` recusa `UPDATE` e `DELETE`.
    expect(JSON.stringify(dados.auditoria)).not.toContain('senha-secreta-do-emitente');
    expect(dados.senha).toBeUndefined();
  });

  it('a abertura recusada por assinatura não registra nada', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(false);

    const resultado = await abrirRnc(entradaValida({ senha: 'senha-errada' }));

    expect(mensagemDeFalha(resultado)).toMatch(/senha/i);
    // Nada foi criado, então nada foi registrado: o log conta o que
    // **aconteceu**, não o que foi tentado. E o carimbo de auditoria nem chega a
    // ser montado, porque a escrita não acontece.
    expect(criarRncMock).not.toHaveBeenCalled();
  });

  it('a abertura recusada por validação não registra nada', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    const resultado = await abrirRnc(entradaValida({ descricao: '   ' }));

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(criarRncMock).not.toHaveBeenCalled();
  });
});

/**
 * Taxa de escrita na abertura (T10.5 · fiação da chave `criacao:`).
 *
 * A chave `criacao:<usuarioId>` (lib/rate-limit) já existia DEFINIDA mas não
 * fiada. Este bloco fixa a fiação em `abrirRnc`, com duas assimetrias em relação
 * ao login:
 *
 * - **CHECK cedo, INCREMENTO tardio.** O bloqueio é conferido logo após a sessão,
 *   ANTES do Zod e do Argon2id (assinar é caro — uma chave já estourada não pode
 *   gastar CPU). O incremento (`registrarFalha`, SEM `limpar`) só acontece DEPOIS
 *   de `criarRnc` com sucesso.
 * - **O sucesso NÃO zera a chave.** Ao contrário do login (que limpa ao acertar a
 *   senha), cada abertura conta: o que se barra é criação em massa. Só o teto de
 *   `MAX_CRIACAO` na janela bloqueia — generoso e separado do 5/15 do login.
 *
 * O bloqueio volta como `{ ok:false, mensagem }` (nunca lançado), como a recusa de
 * assinatura. Os casos ancoram no comportamento OBSERVÁVEL: a chave é
 * pré-estourada pelos helpers de `lib/rate-limit`, sem espiar o estado interno. O
 * relógio congelado (`AGORA`) é o mesmo instante que a action lê em `new Date()`.
 */
describe('abrirRnc — taxa de escrita (chave criacao:)', () => {
  it('estoura a chave criacao: e bloqueia a próxima abertura ANTES do Argon2id', async () => {
    const sessao = await autenticarComo();
    verifyMock.mockResolvedValue(true);

    // Pré-estoura a cota de criação do usuário logado, sem tocar em outro caminho.
    for (let i = 0; i < MAX_CRIACAO; i += 1) {
      registrarFalha(chaveCriacao(sessao.id), AGORA);
    }

    const resultado = await abrirRnc(entradaValida());

    // Bloqueio é resposta de formulário: `{ ok:false }`, não exceção.
    expect(mensagemDeFalha(resultado)).not.toBe('');
    // O corte é ANTES do Argon2id e da escrita: nem a senha é verificada, nem o
    // RNC é criado. Se o check estivesse após `confirmarAssinatura`, `verify`
    // teria sido chamado.
    expect(verifyMock).not.toHaveBeenCalled();
    expect(criarRncMock).not.toHaveBeenCalled();
  });

  it('o sucesso não zera a chave criacao: — N aberturas passam e a seguinte bloqueia', async () => {
    await autenticarComo();
    verifyMock.mockResolvedValue(true);

    // Exatamente `MAX_CRIACAO` aberturas bem-sucedidas: cada uma incrementa a chave
    // (sem `limpar`), e todas passam porque o teto só é atingido na última.
    for (let i = 0; i < MAX_CRIACAO; i += 1) {
      const ok = await abrirRnc(entradaValida());
      expect(sucessoDe(ok)).toEqual(RESULTADO_CRIACAO);
    }

    // A (N+1)ª estoura o teto. Se o sucesso zerasse a chave (como o login), a cota
    // nunca se esgotaria; se o teto fosse o 5 do login, teria travado bem antes.
    const bloqueada = await abrirRnc(entradaValida());
    expect(mensagemDeFalha(bloqueada)).not.toBe('');
    expect(criarRncMock).toHaveBeenCalledTimes(MAX_CRIACAO);
  });

  it('falha de validação ou de senha não consome a cota de criacao:', async () => {
    const sessao = await autenticarComo();

    // Um passo abaixo do teto: sobra exatamente uma vaga de criação.
    for (let i = 0; i < MAX_CRIACAO - 1; i += 1) {
      registrarFalha(chaveCriacao(sessao.id), AGORA);
    }

    // Erro de formulário (descrição vazia): recusado por validação, ANTES da
    // assinatura — não pode gastar a vaga restante.
    verifyMock.mockResolvedValue(true);
    const porValidacao = await abrirRnc(entradaValida({ descricao: '' }));
    expect(mensagemDeFalha(porValidacao)).not.toBe('');

    // Senha errada: recusada pela assinatura — também não grava, também não
    // consome a cota.
    verifyMock.mockResolvedValue(false);
    const porSenha = await abrirRnc(entradaValida({ senha: 'senha-errada' }));
    expect(mensagemDeFalha(porSenha)).not.toBe('');

    // A vaga sobreviveu às duas recusas: a abertura VÁLIDA seguinte ainda passa. Se
    // qualquer recusa tivesse incrementado, a cota chegaria ao teto e esta seria
    // bloqueada. Só a válida cria — as duas recusas não chegam a `criarRnc`.
    verifyMock.mockResolvedValue(true);
    const valida = await abrirRnc(entradaValida());
    expect(sucessoDe(valida)).toEqual(RESULTADO_CRIACAO);
    expect(criarRncMock).toHaveBeenCalledTimes(1);
  });
});
