import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import {
  AcaoAuditoria,
  AcaoTransicao,
  ErroAutorizacao,
  Papel,
  StatusRnc,
  transicao,
} from '@rnc/core';
import {
  cancelarRnc as cancelarNoBanco,
  prisma,
  registrarVerificacao as registrarNoBanco,
} from '@rnc/db';
import { verify } from '@node-rs/argon2';
import { revalidatePath } from 'next/cache';

import { entrar } from '@/app/actions/autenticacao';
import { cancelarRnc, registrarVerificacao } from '@/app/actions/encerramento';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD das server actions do encerramento (@rnc/web,
 * app/actions/encerramento) — E7 · T7.1, T7.2 e T7.3, casos 1 a 17 do plano.
 *
 * As **duas saídas** do ciclo (§3: todo caminho termina em estado fechado, sem
 * reabertura). Elas moram no mesmo arquivo de produção porque compartilham a
 * leitura de autorização e as mensagens de estado — e são testadas juntas pela
 * mesma razão.
 *
 * Montagem igual à de `tratativa-actions.test.ts`: mock central do Prisma,
 * Argon2 mockado, `next/headers` com armazém de cookies falso, `next/cache`
 * mockado (as duas actions revalidam rota), relógio congelado em 21/07/2026 e a
 * sessão aberta pela **própria** `entrar` — então o cookie é um token realmente
 * assinado e `lerSessao()` o valida como em produção.
 *
 * As duas funções de escrita de `@rnc/db` entram como `vi.fn()`: a guarda
 * otimista (`updateMany` + `count === 1`) tem cobertura própria em
 * `packages/db/test/rnc.test.ts`, e aqui o que importa é **o que a action manda
 * gravar** e **quem ela deixa passar**. `prisma.rnc.findFirst` continua real (via
 * mock central) porque é por ele que `obterRnc` aplica a visibilidade.
 *
 * Cinco invariantes carregam o arquivo:
 *
 * - **Papel errado LANÇA `ErroAutorizacao`; estado errado devolve
 *   `{ ok: false }`.** Contrato herdado de E6 e preservado aqui: "você não pode
 *   fazer isso" é falha de permissão, "a RNC não está mais nesse estado" é
 *   resposta de formulário. Os erros são ancorados por **tipo** — um
 *   `rejects.toThrow()` solto seria satisfeito por um `ZodError` e deixaria de
 *   provar a ordem da espinha.
 * - **O destino vem da máquina de estados** (T7.4): `statusDestino` é
 *   `ENCERRADA_EFICAZ` ou `ENCERRADA_INEFICAZ` conforme a resposta de "solução
 *   adequada" (§5.7), e `CANCELADA` no cancelamento. Ele nasce de `transicao()`
 *   com o status lido do banco e o papel da sessão — nada do cliente o alcança.
 * - **Valida antes de assinar** (caso 4): Argon2id é caro e consome tentativa do
 *   rate limit; formulário inválido não pode gastar uma.
 * - **Estado terminal não tem saída, nem para o RGQ** (casos 7 e 15) — §3, sem
 *   reabertura.
 * - **Cancelar não pede senha** (caso 17, decisão 5 do plano). §4 lista TRÊS
 *   assinaturas — abertura, tratativa e verificação. O cancelamento é ato
 *   administrativo do RGQ, protegido pela **justificativa obrigatória** (§6) e
 *   pela confirmação de irreversibilidade, que é etapa de UI.
 *
 * `LogAuditoria` não é asserido em lugar nenhum: a escrita é T8.1 (E8), e E7 só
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
    registrarVerificacao: vi.fn(),
    cancelarRnc: vi.fn(),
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
const rncDb = prisma.rnc as unknown as DelegateMock;

const registrarNoBancoMock = registrarNoBanco as unknown as Mock;
const cancelarNoBancoMock = cancelarNoBanco as unknown as Mock;
const verifyMock = verify as unknown as Mock;
const revalidatePathMock = revalidatePath as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado';
const SENHA_CORRETA = 'senha-correta';

/** Instante congelado: 21/07/2026 12:00 em São Paulo (15:00 UTC). */
const AGORA = new Date('2026-07-21T15:00:00Z');
/** Dia civil de hoje em São Paulo — o "hoje" que o servidor injeta no schema. */
const HOJE_ISO = '2026-07-21';
/** Dia civil de ontem — data de reinspeção válida. */
const ONTEM_ISO = '2026-07-20';
/** Dia civil de amanhã — reinspeção que ainda não aconteceu. */
const AMANHA_ISO = '2026-07-22';

const ID_RNC = 'rnc-1';
const ROTA_LISTA = '/rnc';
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

/** O RGQ — o único que verifica a eficácia e o único que cancela (§6). */
const RGQ = usuario({
  id: 'u-rgq',
  username: 'cqualidade',
  nome: 'Carla Nunes',
  papel: Papel.RGQ,
  setorId: 's-qualidade',
});

/** A pessoa que tratou a RNC — enxerga o documento, mas não o encerra. */
const RESPONSAVEL = usuario({
  id: 'u-maria',
  username: 'msouza',
  nome: 'Maria Souza',
  setorId: 's-manutencao',
});

/** Líder de setor — §6: "só ganha visibilidade". */
const LIDER = usuario({
  id: 'u-lider',
  username: 'mlima',
  nome: 'Marta Lima',
  papel: Papel.LIDER_SETOR,
  setorId: 's-manutencao',
});

const usuarios = new Map<string, Usuario>();

/** A RNC como `obterRnc` a devolve — só o que as actions leem dela. */
type RncNoBanco = {
  id: string;
  numero: string;
  status: StatusRnc;
  responsavelId: string | null;
};

/** Põe a RNC no banco falso — sempre DEPOIS de `autenticarComo`. */
function comRnc(dados: Partial<RncNoBanco> = {}): RncNoBanco {
  const rnc: RncNoBanco = {
    id: ID_RNC,
    numero: '0007/2026',
    status: StatusRnc.AGUARDANDO_VERIFICACAO,
    responsavelId: RESPONSAVEL.id,
    ...dados,
  };
  rncDb.findFirst.mockResolvedValue(rnc);
  return rnc;
}

/** Entrada válida da verificação; cada caso altera só o que está testando. */
function entradaVerificacao(extra: Record<string, unknown> = {}) {
  return {
    rncId: ID_RNC,
    dataReinspecao: ONTEM_ISO,
    solucaoAdequada: true,
    observacoes: 'Reinspeção conforme, sem reincidência.',
    senha: SENHA_CORRETA,
    ...extra,
  };
}

/** Entrada válida do cancelamento (§6) — sem senha (decisão 5). */
function entradaCancelamento(extra: Record<string, unknown> = {}) {
  return {
    rncId: ID_RNC,
    justificativa: 'Aberta em duplicidade da 0012/2026.',
    ...extra,
  };
}

function semear(): void {
  usuarios.clear();
  for (const pessoa of [RGQ, RESPONSAVEL, LIDER]) {
    usuarios.set(pessoa.id, pessoa);
  }
}

/**
 * Liga o banco falso.
 *
 * `findUnique` e `findFirst` recebem a MESMA implementação, despachando pelo
 * formato do `where` (regra do reference doc): a sessão busca usuário por `id`,
 * o login por `username`, e `confirmarAssinatura` relê o `senhaHash` por `id`.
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

  usuarioDb.findUnique.mockImplementation(buscarUsuario);
  usuarioDb.findFirst.mockImplementation(buscarUsuario);
  usuarioDb.update.mockImplementation(async () => null);

  // Sem RNC visível por padrão: cada caso põe a sua com `comRnc`.
  rncDb.findFirst.mockResolvedValue(null);

  // A guarda otimista confirmou a escrita, por padrão.
  registrarNoBancoMock.mockResolvedValue(true);
  cancelarNoBancoMock.mockResolvedValue(true);
}

/** Argumento da n-ésima chamada de um mock, com guarda explícita. */
function argumentoDaChamada<T>(mock: Mock, indice = 0): T {
  const chamada = mock.mock.calls[indice];
  if (!chamada) {
    throw new Error(
      `esperava ao menos ${indice + 1} chamada(s) ao mock, houve ${mock.mock.calls.length}`,
    );
  }
  return chamada[0] as T;
}

/** Primeiro argumento da primeira chamada de um mock, com guarda explícita. */
function primeiroArgumento<T>(mock: Mock): T {
  return argumentoDaChamada<T>(mock, 0);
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

describe('registrarVerificacao — o encerramento do ciclo', () => {
  it('encerra como eficaz quando a solução foi adequada', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarVerificacao(entradaVerificacao());

    sucessoDe(resultado);

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);

    // Argumentos, não só contagem. `statusDestino` é o que o `updateMany` grava
    // como estado final, e ele vem de `transicao()` (T7.4) — não de um literal
    // da action nem do cliente. `statusEsperado` sai do `rnc.status` já
    // autorizado, e é ele que faz a guarda otimista valer.
    expect(dados).toMatchObject({
      rncId: ID_RNC,
      rgqId: RGQ.id,
      solucaoAdequada: true,
      statusEsperado: StatusRnc.AGUARDANDO_VERIFICACAO,
      statusDestino: StatusRnc.ENCERRADA_EFICAZ,
    });

    // T7.4: o esperado sai da PRÓPRIA máquina de estados, não de um literal.
    // Sem isto, um ternário local na action (`solucaoAdequada ? EFICAZ :
    // INEFICAZ`) que nunca chamasse `transicao()` passaria em todos os casos —
    // e seria exatamente a segunda fonte do destino que T7.4 existe para acabar.
    expect(dados.statusDestino).toBe(
      transicao(AcaoTransicao.VERIFICAR_EFICAZ, {
        papel: RGQ.papel,
        status: StatusRnc.AGUARDANDO_VERIFICACAO,
        ehResponsavel: false,
      }),
    );
    // Âncoras de não vacuidade: uma `transicao` que devolvesse o próprio status
    // recebido (ou qualquer constante) satisfaria a igualdade acima dos dois
    // lados ao mesmo tempo.
    expect(dados.statusDestino).toBe(StatusRnc.ENCERRADA_EFICAZ);
    expect(dados.statusDestino).not.toBe(dados.statusEsperado);

    // A carga é montada campo a campo, nunca `{ ...entrada }`: com T8.1 o
    // detalhe da ação vai para o `LogAuditoria` em jsonb, e uma senha em claro
    // gravada num log append-only não tem como ser removida depois.
    expect(dados.senha).toBeUndefined();
    expect(JSON.stringify(dados)).not.toContain(SENHA_CORRETA);

    // As duas telas mudam: a lista ganha o status final e o detalhe troca a
    // seção 3 esmaecida pelo documento fechado. Sem revalidar, o RGQ volta para
    // uma página em cache que ainda mostra "Verificar eficácia".
    expect(revalidatePathMock).toHaveBeenCalledWith(ROTA_LISTA);
    expect(revalidatePathMock).toHaveBeenCalledWith(ROTA_DETALHE);
  });

  it('encerra como ineficaz SEM exigir número (§8 · T11.3) — caso 47', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    verifyMock.mockResolvedValue(true);

    // O "Não" deixou de coletar um número digitado: o RNC encerra ineficaz
    // direto, e o vínculo com o RAC (`Rac.rncOrigemId`) é oferecido depois, no
    // detalhe. A entrada não traz mais `numeroRacLegado`.
    const resultado = await registrarVerificacao(
      entradaVerificacao({ solucaoAdequada: false }),
    );

    sucessoDe(resultado);

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);

    // O desdobramento de §5.7 continua: a MESMA action, a MESMA ação de UI, dois
    // destinos — o "Não" leva a `ENCERRADA_INEFICAZ`.
    expect(dados).toMatchObject({
      solucaoAdequada: false,
      statusDestino: StatusRnc.ENCERRADA_INEFICAZ,
    });

    // A camada de dados NÃO recebe mais o número: o campo saiu do schema, do
    // fluxo de escrita e da carga da action (T11.3).
    expect(dados.numeroRacLegado).toBeUndefined();

    // T7.4: o destino vem da máquina de estados, com a ação que "Não" escolhe.
    expect(dados.statusDestino).toBe(
      transicao(AcaoTransicao.VERIFICAR_INEFICAZ, {
        papel: RGQ.papel,
        status: StatusRnc.AGUARDANDO_VERIFICACAO,
        ehResponsavel: false,
      }),
    );
    expect(dados.statusDestino).not.toBe(dados.statusEsperado);
    expect(dados.statusDestino).not.toBe(StatusRnc.ENCERRADA_EFICAZ);
  });

  it('assina com o instante do carimbo', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });

    // O relógio anda DENTRO da verificação da senha. Com um relógio parado,
    // `assinadoRgqEm` lido no começo da action e o carimbo devolvido por
    // `confirmarAssinatura` seriam indistinguíveis — que é justamente o defeito
    // que este caso existe para pegar (dois instantes distintos em produção).
    const AVANCO_MS = 5000;
    const INSTANTE_DA_ASSINATURA = new Date(AGORA.getTime() + AVANCO_MS);
    verifyMock.mockImplementation(async () => {
      vi.setSystemTime(INSTANTE_DA_ASSINATURA);
      return true;
    });

    await registrarVerificacao(entradaVerificacao());

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);
    const assinadoEm = dados.assinadoRgqEm;

    expect(assinadoEm).toBeInstanceOf(Date);
    // O valor gravado é o do carimbo — lido DEPOIS da senha conferida —, não uma
    // segunda leitura do relógio feita antes (§4: a terceira e última assinatura
    // do fluxo reutiliza `confirmarAssinatura` sem recriar nada).
    expect((assinadoEm as Date).getTime()).toBe(INSTANTE_DA_ASSINATURA.getTime());
    expect((assinadoEm as Date).getTime()).not.toBe(AGORA.getTime());
  });

  it('valida antes de verificar a senha', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    verifyMock.mockResolvedValue(true);

    // Data de reinspeção futura — e "futura" em relação ao "hoje" do SERVIDOR,
    // não a uma constante solta. Amarrar `HOJE_ISO` ao relógio congelado é o que
    // impede este caso de virar decoração se alguém mudar `AGORA`: comparar
    // `AMANHA_ISO > HOJE_ISO` seria confrontar dois literais do próprio arquivo.
    expect(dataIsoEmSaoPaulo(AGORA)).toBe(HOJE_ISO);
    expect(AMANHA_ISO > HOJE_ISO).toBe(true);

    const resultado = await registrarVerificacao(
      entradaVerificacao({ dataReinspecao: AMANHA_ISO }),
    );

    // A mensagem tem que apontar o CAMPO: um texto genérico para tudo passaria
    // aqui e no caso da senha errada com a mesma string, e o RGQ não saberia o
    // que corrigir.
    expect(mensagemDeFalha(resultado)).toMatch(/data|reinspe/i);

    // Argon2id é caro por projeto E consome uma tentativa do rate limit
    // (5/15min). Assinar antes de validar faria um formulário mal preenchido
    // aproximar o RGQ de um bloqueio de 15 minutos.
    expect(verifyMock).not.toHaveBeenCalled();
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa quem não é RGQ', async () => {
    // §5.7 é literal: a seção 3 é **exclusiva do RGQ**. A tela nem renderiza
    // para os outros perfis, mas server action é endpoint HTTP.
    for (const pessoa of [RESPONSAVEL, LIDER]) {
      await autenticarComo(pessoa);
      comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
      verifyMock.mockResolvedValue(true);

      // Ancorado por TIPO: com um `rejects.toThrow()` solto, uma implementação
      // que validasse o Zod antes de autorizar satisfaria o teste com um
      // `ZodError` e a guarda de papel nunca seria provada.
      await expect(registrarVerificacao(entradaVerificacao())).rejects.toThrow(
        ErroAutorizacao,
      );
      expect(registrarNoBancoMock).not.toHaveBeenCalled();
    }
  });

  it('recusa verificar RNC que ainda está em tratativa', async () => {
    await autenticarComo(RGQ);
    // Papel certo, estado errado — o que isola a guarda de ESTADO da de papel.
    comRnc({ status: StatusRnc.EM_TRATATIVA });
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarVerificacao(entradaVerificacao());

    // Estado errado é resposta de formulário, não falha de permissão: o RGQ pode
    // verificar, só não a partir daqui. Verificar agora encerraria o documento
    // pulando a tratativa assinada, que é a seção 2 inteira do FOR 004.
    expect(mensagemDeFalha(resultado)).toMatch(/verifica/i);
    expect(registrarNoBancoMock).not.toHaveBeenCalled();

    // Mesmo argumento do rate limit do caso 4: recusa por ESTADO não pode
    // consumir tentativa de assinatura. A guarda de estado vem antes do Argon2id.
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('recusa verificar RNC já encerrada', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ENCERRADA_EFICAZ });
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarVerificacao(entradaVerificacao());

    // Estado terminal não aceita ação de ninguém, nem do RGQ (§3, sem
    // reabertura). Verificar aqui sobrescreveria a seção 3 já assinada — e
    // campo assinado não é editável (§3); correção pós-assinatura é T8.3.
    expect(mensagemDeFalha(resultado)).toMatch(/verifica/i);
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('senha recusada não grava nada', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    verifyMock.mockResolvedValue(false);

    const resultado = await registrarVerificacao(
      entradaVerificacao({ senha: 'senha-errada' }),
    );

    // A mensagem volta em `{ ok: false }` em vez de lançar: o Next redige
    // mensagens de erro lançadas por server action em produção, e o RGQ veria um
    // texto genérico no lugar de "Senha incorreta". Quem lança para o
    // `ModalAssinatura` é o formulário, com esta mensagem.
    expect(mensagemDeFalha(resultado)).toMatch(/senha/i);

    // A senha verificada é a que veio no envio — com o `verify` mockado
    // devolvendo o mesmo para qualquer entrada, uma action que mandasse outra
    // string para `confirmarAssinatura` passaria em todos os demais casos.
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, 'senha-errada');
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
    // Nem por fora da camada de dados: nenhuma escrita direta de `Rnc` existe
    // em `apps/web` (a regra é `@rnc/db` ou `lib/consulta-rnc.ts`).
    expect(rncDb.updateMany).not.toHaveBeenCalled();
  });

  it('RNC invisível responde como inexistente', async () => {
    await autenticarComo(RGQ);
    // `obterRnc` devolve `null` para "não existe" e para "não é visível", sem
    // distinguir os dois — a mesma política do detalhe (§5.2).
    rncDb.findFirst.mockResolvedValue(null);
    verifyMock.mockResolvedValue(true);

    const resultado = await registrarVerificacao(entradaVerificacao());

    expect(mensagemDeFalha(resultado)).toMatch(/encontrada|visibilidade/i);
    expect(registrarNoBancoMock).not.toHaveBeenCalled();

    // Recusa por visibilidade também não gasta tentativa de assinatura — e
    // conferir a senha de uma RNC que a pessoa nem enxerga seria trabalho caro
    // para responder "não encontrada".
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('sem sessão, lança', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();
    verifyMock.mockResolvedValue(true);

    // Primeiro passo da espinha obrigatória. Ancorado por tipo: para sessão
    // morta a resposta certa é a navegação seguinte levar ao login, e não uma
    // mensagem de formulário.
    await expect(registrarVerificacao(entradaVerificacao())).rejects.toThrow(
      ErroNaoAutenticado,
    );
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
  });

  it('estado mudou entre ler e gravar vira mensagem', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    verifyMock.mockResolvedValue(true);
    // `count === 0` na guarda otimista: outro RGQ verificou primeiro, ou a RNC
    // foi cancelada entre a leitura e a escrita.
    registrarNoBancoMock.mockResolvedValue(false);

    const resultado = await registrarVerificacao(entradaVerificacao());

    // `false` da camada de dados NUNCA pode virar sucesso silencioso: o RGQ
    // fecharia a tela achando que encerrou, e a RNC continuaria na fila dele.
    expect(mensagemDeFalha(resultado)).toMatch(/mudou|situação|recarregue/i);
  });
});

describe('cancelarRnc — a outra saída do ciclo', () => {
  it('cancela com justificativa e registra quem cancelou', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA, responsavelId: null });

    const resultado = await cancelarRnc(entradaCancelamento());

    sucessoDe(resultado);

    const dados = primeiroArgumento<Record<string, unknown>>(cancelarNoBancoMock);

    // §6: "Cancelar | RGQ (com justificativa)". A justificativa é gravada no
    // **documento** (decisão 4 do plano) porque o `LogAuditoria` é T8.1 e porque
    // o log é a trilha, não o documento: sem o campo, o detalhe não teria como
    // explicar por que a RNC está cancelada.
    expect(dados).toMatchObject({
      rncId: ID_RNC,
      canceladoPorId: RGQ.id,
      justificativaCancelamento: 'Aberta em duplicidade da 0012/2026.',
      statusDestino: StatusRnc.CANCELADA,
    });

    // Quem cancelou e quando vêm do SERVIDOR, como `designadoPorId`/`designadoEm`
    // na designação — aceitá-los do cliente deixaria o log de T8.1 nascer
    // mentindo.
    expect(dados.canceladoEm).toBeInstanceOf(Date);
    expect(dados.canceladoEm).toEqual(AGORA);

    // T7.4: o destino sai da máquina de estados. `CANCELAR` é a única transição
    // que parte de TRÊS origens diferentes (§6, "qualquer não encerrado"), então
    // um literal aqui esconderia justamente a que mais depende da tabela.
    expect(dados.statusDestino).toBe(
      transicao(AcaoTransicao.CANCELAR, {
        papel: RGQ.papel,
        status: StatusRnc.ABERTA,
        ehResponsavel: false,
      }),
    );
    expect(dados.statusDestino).toBe(StatusRnc.CANCELADA);
    expect(dados.statusDestino).not.toBe(StatusRnc.ABERTA);
  });

  it('cancela também durante a tratativa e a verificação', async () => {
    await autenticarComo(RGQ);

    // §6: "qualquer não encerrado" — que é literalmente `STATUS_EM_ABERTO`. O
    // caso 12 já cobriu `ABERTA`; estes são os outros dois lados da partição.
    comRnc({ status: StatusRnc.EM_TRATATIVA });
    sucessoDe(await cancelarRnc(entradaCancelamento()));

    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    sucessoDe(await cancelarRnc(entradaCancelamento()));

    // As duas chamadas chegaram à camada de dados com o mesmo destino: uma
    // implementação que só liberasse `ABERTA` deixaria o RGQ sem saída para a
    // RNC que já foi designada — e não há como desfazer a designação.
    expect(cancelarNoBancoMock.mock.calls).toHaveLength(2);
    for (const indice of [0, 1]) {
      const dados = argumentoDaChamada<Record<string, unknown>>(
        cancelarNoBancoMock,
        indice,
      );
      expect(dados.statusDestino).toBe(StatusRnc.CANCELADA);
    }
  });

  it('recusa cancelar sem justificativa', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA, responsavelId: null });

    const resultado = await cancelarRnc(entradaCancelamento({ justificativa: '   ' }));

    // Espaço em branco satisfaria um `min(1)` cru. §6 exige justificativa, e uma
    // justificativa que não diz nada não é justificativa — o cancelamento é
    // definitivo e ninguém poderá perguntar depois (§3).
    expect(mensagemDeFalha(resultado)).toMatch(/justificativa/i);
    expect(cancelarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa cancelar RNC já encerrada', async () => {
    await autenticarComo(RGQ);

    // Os dois desfechos que já são terminais, do lado do encerramento e do lado
    // do próprio cancelamento (cancelar duas vezes trocaria a justificativa
    // gravada e o carimbo de quem cancelou).
    for (const status of [StatusRnc.ENCERRADA_INEFICAZ, StatusRnc.CANCELADA]) {
      comRnc({ status });

      const resultado = await cancelarRnc(entradaCancelamento());

      expect(mensagemDeFalha(resultado)).not.toBe('');
    }

    expect(cancelarNoBancoMock).not.toHaveBeenCalled();
  });

  it('recusa cancelamento de quem não é RGQ', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc({ status: StatusRnc.EM_TRATATIVA });

    // O responsável designado tem ação nesta RNC (`TRATAR`) e enxerga o
    // documento — e mesmo assim não a cancela: §6 dá o cancelamento só ao RGQ.
    // Papel errado LANÇA, e não devolve `{ ok: false }`.
    await expect(cancelarRnc(entradaCancelamento())).rejects.toThrow(ErroAutorizacao);
    expect(cancelarNoBancoMock).not.toHaveBeenCalled();
  });

  it('cancelar não verifica senha', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ABERTA, responsavelId: null });
    verifyMock.mockResolvedValue(true);

    sucessoDe(await cancelarRnc(entradaCancelamento()));

    // Decisão 5 do plano: §4 lista TRÊS assinaturas — abertura, tratativa e
    // verificação. O cancelamento é ato administrativo do RGQ, como a designação
    // (§5.5, "modal simples"): o que o protege é a justificativa obrigatória
    // mais a confirmação de irreversibilidade na UI. Uma senha exigida aqui
    // consumiria tentativa do rate limit de assinatura sem ser assinatura.
    expect(verifyMock).not.toHaveBeenCalled();
    expect(cancelarNoBancoMock).toHaveBeenCalledTimes(1);
  });
});


/**
 * Log de auditoria do encerramento (E8 · T8.1).
 *
 * §9 lista "cada assinatura" e "cancelamento". As duas escritas deste arquivo
 * são justamente essas — a terceira assinatura do fluxo e a saída
 * administrativa.
 */
describe('auditoria do encerramento', () => {
  it('a verificação registra VERIFICACAO_REGISTRADA com o desfecho', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.AGUARDANDO_VERIFICACAO });
    verifyMock.mockResolvedValue(true);

    await registrarVerificacao(entradaVerificacao({ solucaoAdequada: false }));

    const dados = primeiroArgumento<Record<string, unknown>>(registrarNoBancoMock);
    const auditoria = dados.auditoria as Record<string, unknown>;
    const detalhe = auditoria.detalhe as Record<string, unknown>;

    expect(auditoria.acao).toBe(AcaoAuditoria.VERIFICACAO_REGISTRADA);
    expect(auditoria.usuarioId).toBe(RGQ.id);
    expect(auditoria.ip).toBe('10.0.0.7');

    // O desfecho liga esta RNC ao ciclo de ação corretiva (§12), e não há
    // reabertura para reconstituí-lo (§3). §8 (T11.3): sem número no detalhe — o
    // vínculo é `Rac.rncOrigemId`.
    expect(detalhe.desfecho).toBe(StatusRnc.ENCERRADA_INEFICAZ);
    expect(detalhe.numeroRacLegado).toBeUndefined();

    // A carga é montada campo a campo: a senha da assinatura não chega ao log.
    expect(JSON.stringify(auditoria)).not.toContain(SENHA_CORRETA);
  });

  it('o cancelamento registra RNC_CANCELADA com o estado de origem', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.EM_TRATATIVA });

    await cancelarRnc(entradaCancelamento());

    const dados = primeiroArgumento<Record<string, unknown>>(cancelarNoBancoMock);
    const auditoria = dados.auditoria as Record<string, unknown>;
    const detalhe = auditoria.detalhe as Record<string, unknown>;

    expect(auditoria.acao).toBe(AcaoAuditoria.RNC_CANCELADA);

    // De onde a RNC saiu é a informação que o **documento não guarda**: depois
    // do cancelamento, `status` é `CANCELADA` e ponto. Sem o log não há como
    // saber se ela foi cancelada antes ou depois de designada.
    expect(detalhe.statusAnterior).toBe(StatusRnc.EM_TRATATIVA);
    expect(detalhe.justificativa).toBe('Aberta em duplicidade da 0012/2026.');
  });

  it('recusa por estado não registra nada', async () => {
    await autenticarComo(RGQ);
    comRnc({ status: StatusRnc.ENCERRADA_EFICAZ });
    verifyMock.mockResolvedValue(true);

    await registrarVerificacao(entradaVerificacao());
    await cancelarRnc(entradaCancelamento());

    // Falha esperada não audita: nada mudou no documento, então nada entra na
    // trilha. As duas escritas nem chegam a ser chamadas, e é dentro delas que o
    // log é gravado.
    expect(registrarNoBancoMock).not.toHaveBeenCalled();
    expect(cancelarNoBancoMock).not.toHaveBeenCalled();
  });
});
