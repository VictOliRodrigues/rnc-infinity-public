import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { AcaoAuditoria } from '@rnc/core/auditoria';
import { STATUS_EM_ABERTO } from '@rnc/core/estado/status';

import { prisma } from '../src/cliente';
import {
  cancelarRnc,
  corrigirRnc,
  criarRnc,
  designarResponsavel,
  registrarTratativa,
  registrarVerificacao,
} from '../src/rnc';

import type { DelegateMock, PrismaMock } from './prisma-mock';

/**
 * Testes TDD da criação de RNC (@rnc/db, src/rnc) — E4 · T4.1.
 *
 * Escopo §7: o número é gerado **dentro da transação de criação**, "para evitar
 * buraco ou duplicidade", com o sequencial reiniciando em janeiro e o número
 * inicial como parâmetro da implantação (`RNC_SEQ_INICIAL`).
 *
 * Três invariantes que os casos protegem:
 *
 * - **A leitura do último sequencial e a escrita acontecem na MESMA transação.**
 *   Fora dela, dois envios simultâneos leem o mesmo último número.
 * - **A numeração é serializada por uma trava consultiva por ano**
 *   (`pg_advisory_xact_lock`), tomada ANTES da leitura. O `@@unique([ano,
 *   sequencial])` sozinho não evita a corrida: ele a transforma em violação de
 *   unicidade — ou seja, num erro na cara de quem já assinou. Ele é rede de
 *   segurança do banco, não o mecanismo.
 * - **O status inicial é fixado aqui**, no servidor, e não vem do chamador.
 *
 * O Prisma vem do mock central `createPrismaMock()` (regra do reference doc
 * `rnc-db.md` — nunca mock inline). `RNC_SEQ_INICIAL` é injetado com
 * `vi.stubEnv`, porque ele é lido em runtime a cada criação.
 */

vi.mock('../src/cliente', async () => {
  const { createPrismaMock } = await import('./prisma-mock');
  return { prisma: createPrismaMock() };
});

const clienteDb = prisma as unknown as PrismaMock;
const rncDb = prisma.rnc as unknown as DelegateMock;
const logDb = () => clienteDb.logAuditoria as unknown as DelegateMock;
const executeRaw = () => clienteDb.$executeRaw as Mock;
const transacao = () => clienteDb.$transaction as Mock;

/** Instante da abertura: 21/07/2026 14:30 em São Paulo — ano 2026 sem ambiguidade. */
const ABERTURA = new Date('2026-07-21T14:30:00-03:00');
/** Dia inteiro do ocorrido, já ancorado ao meio-dia UTC pelo core. */
const OCORRIDO = new Date('2026-07-20T12:00:00.000Z');

/**
 * O carimbo de auditoria que a server action monta e passa a cada escrita
 * (E8 · T8.1). Nunca contém senha: a carga da action é montada campo a campo.
 */
const AUDITORIA_ABERTURA = {
  usuarioId: 'u-emitente',
  acao: AcaoAuditoria.RNC_ABERTA,
  detalhe: { tipos: ['PRODUTO_SERVICO'], emitente: 'João da Silva' },
  ip: '10.0.0.7',
};

const DADOS_ABERTURA = {
  emitenteId: 'u-emitente',
  emitenteSetorId: 's-producao',
  dataAbertura: ABERTURA,
  dataOcorrido: OCORRIDO,
  tipos: ['PRODUTO_SERVICO' as const],
  descricao: 'A peça saiu da linha com a solda fora da especificação.',
  assinadoEmitenteEm: ABERTURA,
  auditoria: AUDITORIA_ABERTURA,
};

/**
 * Primeiro argumento da primeira chamada de um mock, com guarda explícita —
 * mensagem útil quando a chamada esperada simplesmente não aconteceu.
 */
function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

/** Ordem global da primeira invocação de um mock (para asserir sequência). */
function ordemDaPrimeiraChamada(mock: Mock): number {
  const ordem = mock.mock.invocationCallOrder[0];
  if (ordem === undefined) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return ordem;
}

/**
 * Retrato de quantas chamadas já tinham acontecido quando o callback da
 * transação terminou.
 *
 * É o que distingue "rodou depois que a transação abriu" de "rodou DENTRO
 * dela": uma implementação que calculasse o sequencial na transação e criasse a
 * RNC depois (`await prisma.$transaction(...)` seguido de `prisma.rnc.create`)
 * satisfaz qualquer asserção de ordem, mas deixa este retrato com `create: 0` —
 * e é exatamente o "gerar número fora de `$transaction`" da lista "Não fazer".
 */
let dentroDaTransacao: {
  executeRaw: number;
  findFirst: number;
  create: number;
  updateMany: number;
  logCreate: number;
} | null = null;

/**
 * Reimplementa o `$transaction` do mock CENTRAL preservando o contrato dele
 * (callback recebe o próprio mock como `tx`; array vira `Promise.all`) e tira o
 * retrato ao fim do callback. Continua sendo o mock central — só instrumentado.
 *
 * Desde E8 o retrato inclui `logCreate`: é ele que separa "o log foi escrito" de
 * "o log foi escrito DENTRO da transação da escrita que o originou". Um log
 * gravado fora sobreviveria ao rollback — e log que sobrevive a um rollback é
 * pior que log nenhum.
 */
function instrumentarTransacao(): void {
  transacao().mockImplementation(async (argumento: unknown) => {
    if (typeof argumento !== 'function') {
      return Promise.all(argumento as readonly unknown[]);
    }

    const retorno = await (argumento as (tx: PrismaMock) => unknown)(clienteDb);

    dentroDaTransacao = {
      executeRaw: executeRaw().mock.calls.length,
      findFirst: rncDb.findFirst.mock.calls.length,
      create: rncDb.create.mock.calls.length,
      updateMany: rncDb.updateMany.mock.calls.length,
      logCreate: (logDb().create as Mock).mock.calls.length,
    };

    return retorno;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('RNC_SEQ_INICIAL', '1');
  dentroDaTransacao = null;
  instrumentarTransacao();

  // Sem RNC no ano, por padrão. Cada caso que precisa de série ajusta o seu.
  rncDb.findFirst.mockResolvedValue(null);
  rncDb.create.mockImplementation(async (argumento: unknown) => ({
    id: 'rnc-novo',
    ...((argumento as { data?: Record<string, unknown> })?.data ?? {}),
  }));
  (logDb().create as Mock).mockResolvedValue({ id: 'log-1' });
});

/** O `data` da n-ésima inserção no log, com guarda explícita. */
function dadosDoLog(indice = 0): Record<string, unknown> {
  const chamada = (logDb().create as Mock).mock.calls[indice];
  if (!chamada) {
    throw new Error(
      `esperava ao menos ${indice + 1} escrita(s) no LogAuditoria, houve ${
        (logDb().create as Mock).mock.calls.length
      }`,
    );
  }
  return (chamada[0] as { data: Record<string, unknown> }).data;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('criarRnc — numeração', () => {
  it('gera o primeiro número do ano quando não há RNC', async () => {
    rncDb.findFirst.mockResolvedValue(null);

    await criarRnc(DADOS_ABERTURA);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(rncDb.create);
    expect(argumento.data).toMatchObject({
      sequencial: 1,
      numero: '0001/2026',
      ano: 2026,
    });
  });

  it('continua a série a partir do último sequencial do ano', async () => {
    rncDb.findFirst.mockResolvedValue({ sequencial: 12 });

    await criarRnc(DADOS_ABERTURA);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(rncDb.create);
    expect(argumento.data).toMatchObject({ sequencial: 13, numero: '0013/2026' });
  });

  it('honra o sequencial inicial configurado', async () => {
    // "Número inicial configurável" (T4.1): a implantação que já tem RNC em
    // papel até 249 começa a série digital em 250 (escopo §7).
    vi.stubEnv('RNC_SEQ_INICIAL', '250');
    rncDb.findFirst.mockResolvedValue(null);

    await criarRnc(DADOS_ABERTURA);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(rncDb.create);
    expect(argumento.data).toMatchObject({ sequencial: 250, numero: '0250/2026' });
  });

  it('consulta o último sequencial filtrando pelo ano e em ordem decrescente', async () => {
    await criarRnc(DADOS_ABERTURA);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      orderBy: Record<string, unknown>;
    }>(rncDb.findFirst);

    // Sem o filtro por ano a série NÃO reinicia em janeiro: a primeira RNC de
    // 2027 continuaria a numeração de 2026 (escopo §7).
    expect(argumento.where).toMatchObject({ ano: 2026 });
    // Sem `desc` o "último" seria o primeiro, e todo número sairia repetido.
    expect(argumento.orderBy).toMatchObject({ sequencial: 'desc' });
  });
});

describe('criarRnc — atomicidade', () => {
  it('grava tudo dentro de uma única transação', async () => {
    await criarRnc(DADOS_ABERTURA);

    expect(transacao()).toHaveBeenCalledTimes(1);
    // Modo callback (não array): é o que permite ler o último sequencial e
    // escrever a RNC no mesmo escopo transacional.
    expect(typeof primeiroArgumento<unknown>(transacao())).toBe('function');

    // Requisito literal do escopo §7. O retrato é tirado ao FIM do callback:
    // qualquer uma dessas chamadas que vazasse para fora da transação apareceria
    // aqui como zero. `logCreate: 1` é E8 · T8.1 — o log de `RNC_ABERTA` entra
    // na transação **que já existia**, sem uma segunda.
    expect(dentroDaTransacao).toEqual({
      executeRaw: 1,
      findFirst: 1,
      create: 1,
      updateMany: 0,
      logCreate: 1,
    });
  });

  it('trava a numeração do ano antes de ler o último sequencial', async () => {
    await criarRnc(DADOS_ABERTURA);

    expect(executeRaw()).toHaveBeenCalledTimes(1);

    // A ORDEM é o ponto: travar depois de ler não serializa nada — os dois
    // envios simultâneos já teriam lido o mesmo último sequencial.
    expect(ordemDaPrimeiraChamada(executeRaw())).toBeLessThan(
      ordemDaPrimeiraChamada(rncDb.findFirst),
    );

    // E a trava precisa estar DENTRO da transação: `pg_advisory_xact_lock` é
    // liberada no fim da transação que a tomou. Tomada fora, ela é liberada na
    // hora e não serializa absolutamente nada — com a ordem acima ainda verde.
    expect(dentroDaTransacao?.executeRaw).toBe(1);

    const chamada = executeRaw().mock.calls[0];
    if (!chamada) throw new Error('esperava a trava de numeração, e não houve nenhuma');

    const [trechos, ...valores] = chamada as [readonly string[], ...unknown[]];
    expect(trechos.join('')).toContain('pg_advisory_xact_lock');
    // A trava é POR ANO: uma trava global serializaria a abertura de anos
    // diferentes sem necessidade, e uma trava sem o ano não protegeria a série.
    expect(valores).toContain(2026);

    // Os dois parâmetros precisam de cast EXPLÍCITO para `int`. O Postgres só
    // tem os overloads `(bigint)` e `(integer, integer)`, e o Prisma serializa
    // `number` do JS como bigint — sem cast, a chamada de duas chaves procura
    // um `pg_advisory_xact_lock(bigint, bigint)` que não existe e estoura 42883
    // no envio da RNC. Não há cast implícito de bigint para integer.
    //
    // Este mock nunca fala com o Postgres, então o SQL é tudo o que dá para
    // asserir aqui: é a asserção que separa "a trava foi pedida" de "a trava
    // roda".
    for (const trecho of trechos.slice(1)) {
      expect(trecho).toMatch(/^::int\b/);
    }
  });
});

describe('criarRnc — gravação', () => {
  it('abre o RNC no status ABERTA', async () => {
    await criarRnc(DADOS_ABERTURA);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(rncDb.create);
    // Escopo §5.4: "após o envio o RNC entra em ABERTA". O status é fixado
    // aqui, no servidor — não é parâmetro e não vem do cliente.
    expect(argumento.data.status).toBe('ABERTA');
  });

  it('grava a data de abertura e a assinatura do emitente no mesmo instante', async () => {
    await criarRnc(DADOS_ABERTURA);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(rncDb.create);
    // Uma diferença de segundos entre "data de abertura" e "assinado em"
    // apareceria como inconsistência no FOR 004 impresso (E9).
    expect(argumento.data.dataAbertura).toEqual(ABERTURA);
    expect(argumento.data.assinadoEmitenteEm).toEqual(ABERTURA);
  });

  it('recusa criar com sequencial inicial inválido no ambiente', async () => {
    vi.stubEnv('RNC_SEQ_INICIAL', '0');

    // Ancorado na mensagem de `lerSeqInicial`: um `rejects.toThrow()` solto
    // seria satisfeito por qualquer `TypeError` de implementação incompleta, e o
    // caso ficaria verde sem que a validação do ambiente existisse.
    await expect(criarRnc(DADOS_ABERTURA)).rejects.toThrow(/RNC_SEQ_INICIAL/);

    // Semear numeração inválida corromperia a série de identificação, que é
    // imutável e difícil de reverter: melhor falhar sem gravar nada.
    expect(rncDb.create).not.toHaveBeenCalled();
    // Nem no log: o log conta o que **aconteceu**, não o que foi tentado.
    expect(logDb().create).not.toHaveBeenCalled();
  });
});

/**
 * Log de auditoria nas cinco escritas (E8 · T8.1).
 *
 * §9 lista as ações auditáveis e todas são de **escrita**. Duas invariantes
 * carregam este bloco e os que vêm depois:
 *
 * - **O log entra na MESMA transação da escrita que o originou.** Até E7 as
 *   quatro escritas de estado eram `updateMany` solto; agora rodam dentro de
 *   `$transaction` junto do `logAuditoria.create`. Log que sobrevive a um
 *   rollback é pior que log nenhum.
 * - **O log só é gravado quando a guarda otimista CONFIRMOU** (`count === 1`).
 *   `count === 0` continua devolvendo `false` — e agora também significa "nada
 *   foi registrado".
 */
describe('criarRnc — auditoria', () => {
  it('registra RNC_ABERTA dentro da mesma transação da criação', async () => {
    await criarRnc(DADOS_ABERTURA);

    expect(logDb().create).toHaveBeenCalledTimes(1);
    // Uma transação só, a que já existia por causa da numeração (T4.1).
    expect(transacao()).toHaveBeenCalledTimes(1);
    expect(dentroDaTransacao?.logCreate).toBe(1);

    const dados = dadosDoLog();
    expect(dados).toMatchObject({
      rncId: 'rnc-novo',
      usuarioId: 'u-emitente',
      acao: AcaoAuditoria.RNC_ABERTA,
      ip: '10.0.0.7',
    });
  });

  it('funde o número gerado no detalhe do log', async () => {
    await criarRnc(DADOS_ABERTURA);

    const detalhe = dadosDoLog().detalhe as Record<string, unknown>;

    // O `numero` é a **única** informação do log que só nasce dentro da
    // transação: a action não pode montá-la, porque a numeração é transacional
    // (§7). Sem ela, a linha do tempo de uma RNC aberta diria "RNC aberta" sem
    // dizer qual.
    expect(detalhe.numero).toBe('0001/2026');

    // E o que a action montou continua lá — a fusão acrescenta, não substitui.
    expect(detalhe.emitente).toBe('João da Silva');
    expect(detalhe.tipos).toEqual(['PRODUTO_SERVICO']);
  });
});

/**
 * Designação e tratativa (E6 · T6.1, T6.2 e T6.4) — casos 18 a 24 do plano.
 *
 * As duas escritas que fazem a RNC **mudar de estado** pela primeira vez. A
 * invariante que os casos abaixo protegem é a **guarda otimista**: entre ler a
 * RNC (para autorizar, na server action) e gravar, outro request pode ter
 * mudado o estado. Por isso as duas usam `updateMany` com o estado esperado
 * dentro do `where` e conferem `count === 1`:
 *
 * - designação: `{ id, status: statusEsperado }` — `ABERTA` na designação,
 *   `EM_TRATATIVA` na redesignação;
 * - tratativa: `{ id, status: EM_TRATATIVA, responsavelId }` — se o RGQ
 *   redesignou enquanto a pessoa preenchia o formulário, o envio atrasado
 *   **falha** em vez de gravar por cima da designação nova.
 *
 * `count === 0` vira `false`, que a action transforma em mensagem — nunca em
 * sucesso silencioso. `update` (por chave única) gravaria sempre e apagaria a
 * guarda inteira; é por isso que os casos também asserem que ele não é chamado.
 */

/** Instante da designação — 21/07/2026 09:15 em São Paulo. */
const DESIGNADO_EM = new Date('2026-07-21T09:15:00-03:00');
/** Instante da assinatura do responsável, no fim do mesmo dia. */
const ASSINADO_RESPONSAVEL_EM = new Date('2026-07-21T16:40:00-03:00');
/** Dia da resolução, já ancorado ao meio-dia UTC pelo core. */
const RESOLUCAO = new Date('2026-07-20T12:00:00.000Z');

const DADOS_DESIGNACAO = {
  rncId: 'rnc-1',
  responsavelId: 'u-maria',
  responsavelSetorId: 's-manutencao',
  designadoPorId: 'u-rgq',
  designadoEm: DESIGNADO_EM,
  statusEsperado: 'ABERTA' as const,
  // E7 · T7.4: o destino deixa de ser literal daqui e passa a vir de
  // `transicao()`, no core — ver a nota do bloco de T7.4 mais abaixo.
  statusDestino: 'EM_TRATATIVA' as const,
  auditoria: {
    usuarioId: 'u-rgq',
    acao: AcaoAuditoria.RNC_DESIGNADA,
    detalhe: {
      alteracoes: [
        { campo: 'responsavelId', antes: null, depois: 'u-maria' },
        { campo: 'responsavel', antes: null, depois: 'Maria Souza' },
      ],
    },
    ip: '10.0.0.7',
  },
};

const DADOS_TRATATIVA = {
  rncId: 'rnc-1',
  responsavelId: 'u-maria',
  disposicoes: ['CORRECAO' as const],
  descricaoDisposicao: 'Peça retrabalhada e reinspecionada.',
  dataResolucao: RESOLUCAO,
  assinadoResponsavelEm: ASSINADO_RESPONSAVEL_EM,
  statusEsperado: 'EM_TRATATIVA' as const,
  statusDestino: 'AGUARDANDO_VERIFICACAO' as const,
  auditoria: {
    usuarioId: 'u-maria',
    acao: AcaoAuditoria.TRATATIVA_REGISTRADA,
    detalhe: { disposicoes: ['CORRECAO'], responsavel: 'Maria Souza' },
    ip: '10.0.0.8',
  },
};

/**
 * Campos das seções 1 e 3 do FOR 004, mais a numeração.
 *
 * Nenhum deles pode aparecer no `data` da tratativa: a seção 1 está **assinada**
 * pelo emitente (§3 — campo assinado não é editável) e a seção 3 é da
 * verificação do RGQ (E7). Uma carga montada por espalhamento da entrada da
 * action é o caminho por onde isso acontece sem ninguém perceber.
 */
const CAMPOS_DE_OUTRAS_SECOES = [
  'numero',
  'ano',
  'sequencial',
  'emitenteId',
  'emitenteSetorId',
  'dataAbertura',
  'dataOcorrido',
  'tipos',
  'terceiroEnvolvido',
  'descricao',
  'assinadoEmitenteEm',
  'rgqId',
  'dataReinspecao',
  'solucaoAdequada',
  'numeroRacLegado',
  'observacoes',
  'assinadoRgqEm',
];

describe('designarResponsavel', () => {
  beforeEach(() => {
    // Uma linha atingida é o caso normal; os casos de concorrência trocam isto.
    rncDb.updateMany.mockResolvedValue({ count: 1 });
  });

  it('designa gravando responsável, setor, quem designou e o estado', async () => {
    const confirmado = await designarResponsavel(DADOS_DESIGNACAO);

    expect(confirmado).toBe(true);
    expect(rncDb.updateMany).toHaveBeenCalledTimes(1);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // O estado de destino continua vindo do SERVIDOR — mas, desde T7.4, de
    // `transicao()` no core e não de um literal daqui (o caso de regressão logo
    // abaixo é o que prova isso). Os quatro campos são o "para quem, de que
    // setor, por quem e quando" de §5.5; `designadoEm` é também o carimbo de
    // referência de "Parado há" em `EM_TRATATIVA` (E5).
    expect(argumento.data).toMatchObject({
      status: 'EM_TRATATIVA',
      responsavelId: 'u-maria',
      responsavelSetorId: 's-manutencao',
      designadoPorId: 'u-rgq',
      designadoEm: DESIGNADO_EM,
    });
  });

  it('a designação só grava no estado esperado', async () => {
    await designarResponsavel(DADOS_DESIGNACAO);

    const argumento = primeiroArgumento<{ where: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // `toEqual` e não `toMatchObject`: o `where` é a guarda inteira. Uma
    // condição a menos (só o `id`) transforma a escrita condicional em escrita
    // incondicional, que é exatamente o que `update` já faria.
    expect(argumento.where).toEqual({ id: 'rnc-1', status: 'ABERTA' });

    // E a escrita é `updateMany`, não `update`: `update` casa por chave única,
    // ignora o resto do `where` e não devolve contagem para conferir.
    expect(rncDb.update).not.toHaveBeenCalled();
  });

  it('devolve falso quando nada foi atualizado', async () => {
    rncDb.updateMany.mockResolvedValue({ count: 0 });

    // Falha esperada, não excepcional: outro RGQ designou primeiro, ou a RNC foi
    // cancelada entre a leitura e a escrita. Quem chama transforma isso em
    // mensagem; lançar aqui viraria erro 500 numa disputa banal.
    await expect(designarResponsavel(DADOS_DESIGNACAO)).resolves.toBe(false);
  });

  it('a redesignação exige que a RNC esteja em tratativa', async () => {
    const confirmado = await designarResponsavel({
      ...DADOS_DESIGNACAO,
      responsavelId: 'u-joao',
      responsavelSetorId: 's-producao',
      statusEsperado: 'EM_TRATATIVA',
    });

    expect(confirmado).toBe(true);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(rncDb.updateMany);

    // Transição permitida `EM_TRATATIVA → EM_TRATATIVA` (§5.5): a origem muda,
    // o destino não. Um `statusEsperado` ignorado deixaria redesignar uma RNC
    // que já saiu da tratativa; um destino tirado do `statusEsperado` faria a
    // designação a partir de `ABERTA` gravar `ABERTA` de volta.
    expect(argumento.where.status).toBe('EM_TRATATIVA');
    expect(argumento.data.status).toBe('EM_TRATATIVA');
    expect(argumento.data.responsavelId).toBe('u-joao');
  });

  it('designarResponsavel usa o destino recebido', async () => {
    await designarResponsavel(DADOS_DESIGNACAO);

    const daDesignacao = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // O valor certo, primeiro: a designação leva a RNC para `EM_TRATATIVA`.
    expect(daDesignacao.data.status).toBe('EM_TRATATIVA');

    // E agora a prova de que ele veio do PARÂMETRO, e não de um literal que por
    // acaso coincide. Sem esta segunda chamada, o `'EM_TRATATIVA' satisfies
    // StatusRnc` que estava escrito aqui antes de T7.4 passaria no teste
    // inteiro — e continuaria existindo a segunda fonte do destino que T7.4
    // existe para acabar (a tabela do core dizia `EM_TRATATIVA`, o `updateMany`
    // também). O valor abaixo não é uma transição real: é justamente por isso
    // que ele só pode chegar ao `data` sendo repassado.
    vi.clearAllMocks();
    rncDb.updateMany.mockResolvedValue({ count: 1 });

    await designarResponsavel({
      ...DADOS_DESIGNACAO,
      statusDestino: 'AGUARDANDO_VERIFICACAO',
    });

    const sondagem = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );
    expect(sondagem.data.status).toBe('AGUARDANDO_VERIFICACAO');
  });
});

describe('registrarTratativa', () => {
  beforeEach(() => {
    rncDb.updateMany.mockResolvedValue({ count: 1 });
  });

  it('a tratativa só grava para o responsável designado', async () => {
    await registrarTratativa(DADOS_TRATATIVA);

    const argumento = primeiroArgumento<{ where: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // A guarda tem TRÊS condições, e a terceira é a que importa: se o RGQ
    // redesignou enquanto esta pessoa preenchia o formulário, o envio atrasado
    // não pode gravar por cima da designação nova — nem assinar em nome de quem
    // não é mais o responsável (§4, a assinatura é pessoal).
    expect(argumento.where).toEqual({
      id: 'rnc-1',
      status: 'EM_TRATATIVA',
      responsavelId: 'u-maria',
    });

    expect(rncDb.update).not.toHaveBeenCalled();
  });

  it('a tratativa move para aguardando verificação', async () => {
    const confirmado = await registrarTratativa(DADOS_TRATATIVA);

    expect(confirmado).toBe(true);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // Transição `EM_TRATATIVA → AGUARDANDO_VERIFICACAO` (§5.6), com a seção 2
    // inteira. `assinadoResponsavelEm` é o carimbo que fecha a seção e vira o
    // novo instante de referência de "Parado há".
    expect(argumento.data).toMatchObject({
      status: 'AGUARDANDO_VERIFICACAO',
      disposicoes: ['CORRECAO'],
      descricaoDisposicao: 'Peça retrabalhada e reinspecionada.',
      dataResolucao: RESOLUCAO,
      assinadoResponsavelEm: ASSINADO_RESPONSAVEL_EM,
    });
  });

  it('não escreve campo de outra seção', async () => {
    await registrarTratativa(DADOS_TRATATIVA);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );
    const chaves = Object.keys(argumento.data);

    // Prova de que a varredura não é vacuosa: a carga existe e traz a seção 2.
    expect(chaves).toContain('descricaoDisposicao');

    for (const campo of CAMPOS_DE_OUTRAS_SECOES) {
      expect(chaves).not.toContain(campo);
    }
  });

  it('registrarTratativa usa origem e destino recebidos', async () => {
    await registrarTratativa(DADOS_TRATATIVA);

    const daTratativa = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(rncDb.updateMany);

    // Os valores certos: `EM_TRATATIVA → AGUARDANDO_VERIFICACAO` (§5.6).
    expect(daTratativa.where.status).toBe('EM_TRATATIVA');
    expect(daTratativa.data.status).toBe('AGUARDANDO_VERIFICACAO');

    // E a prova de que os dois vieram dos PARÂMETROS: antes de T7.4 os dois
    // estavam escritos como literais dentro desta função, e um teste que só
    // conferisse os valores acima ficaria verde com a segunda fonte do destino
    // intacta. Os valores da sondagem não formam transição real — só chegam ao
    // `where`/`data` se forem repassados.
    vi.clearAllMocks();
    rncDb.updateMany.mockResolvedValue({ count: 1 });

    await registrarTratativa({
      ...DADOS_TRATATIVA,
      statusEsperado: 'ABERTA',
      statusDestino: 'ENCERRADA_EFICAZ',
    });

    const sondagem = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(rncDb.updateMany);

    expect(sondagem.where.status).toBe('ABERTA');
    expect(sondagem.data.status).toBe('ENCERRADA_EFICAZ');
  });
});

/**
 * Verificação da eficácia e cancelamento (E7 · T7.1 a T7.4) — casos 1 a 8 do
 * plano.
 *
 * As duas escritas que **fecham** o ciclo (§3: todo caminho termina em estado
 * fechado, sem reabertura). Elas repetem a guarda otimista das duas de E6, com
 * duas novidades que os casos abaixo protegem:
 *
 * - **O destino não mora mais aqui.** `statusDestino` é parâmetro nas quatro
 *   escritas de estado, e nasce de `transicao()` no core (T7.4, decisão 3 do
 *   plano). "A tabela do core diz `ENCERRADA_EFICAZ`, o `updateMany` também
 *   diz" são duas fontes para o mesmo fato — e a segunda foi a que existiu de
 *   E6 até aqui.
 * - **O cancelamento condiciona pela PARTIÇÃO, não por um status.** "Qualquer
 *   não encerrado" (§6) é literalmente `STATUS_EM_ABERTO`, importado de
 *   `@rnc/core/estado/status`. Reescrever os três status à mão no `where`
 *   criaria a quarta cópia da partição — e um status novo no enum entraria do
 *   lado errado sem nada acusar.
 *
 * `cancelarRnc` **não** recebe `statusEsperado`: o `in` já é a guarda, e ela é
 * mais forte que o estado lido — a RNC pode ter mudado de `ABERTA` para
 * `EM_TRATATIVA` entre a leitura e a escrita, e cancelar continua valendo.
 */

/** Dia da reinspeção, já ancorado ao meio-dia UTC pelo core. */
const REINSPECAO = new Date('2026-07-21T12:00:00.000Z');
/** Carimbo da assinatura do RGQ (§4) — a terceira e última do fluxo. */
const ASSINADO_RGQ_EM = new Date('2026-07-21T18:20:00-03:00');
/** Instante do cancelamento — 21/07/2026 10:05 em São Paulo. */
const CANCELADO_EM = new Date('2026-07-21T10:05:00-03:00');

const DADOS_VERIFICACAO = {
  rncId: 'rnc-1',
  rgqId: 'u-rgq',
  dataReinspecao: REINSPECAO,
  solucaoAdequada: true,
  observacoes: 'Reinspeção conforme, sem reincidência.',
  assinadoRgqEm: ASSINADO_RGQ_EM,
  statusEsperado: 'AGUARDANDO_VERIFICACAO' as const,
  statusDestino: 'ENCERRADA_EFICAZ' as const,
  auditoria: {
    usuarioId: 'u-rgq',
    acao: AcaoAuditoria.VERIFICACAO_REGISTRADA,
    detalhe: { desfecho: 'ENCERRADA_EFICAZ', solucaoAdequada: true },
    ip: '10.0.0.9',
  },
};

const DADOS_CANCELAMENTO = {
  rncId: 'rnc-1',
  canceladoPorId: 'u-rgq',
  canceladoEm: CANCELADO_EM,
  justificativaCancelamento: 'Aberta em duplicidade da 0012/2026.',
  statusDestino: 'CANCELADA' as const,
  auditoria: {
    usuarioId: 'u-rgq',
    acao: AcaoAuditoria.RNC_CANCELADA,
    detalhe: {
      statusAnterior: 'ABERTA',
      justificativa: 'Aberta em duplicidade da 0012/2026.',
    },
    ip: '10.0.0.9',
  },
};

/** Correção pós-assinatura (E8 · T8.3) — só o campo que o RGQ mudou. */
const DADOS_CORRECAO = {
  rncId: 'rnc-1',
  campos: { descricao: 'descrição corrigida' },
  statusEsperado: 'ENCERRADA_EFICAZ' as const,
  auditoria: {
    usuarioId: 'u-rgq',
    acao: AcaoAuditoria.RNC_CORRIGIDA,
    detalhe: {
      justificativa: 'Erro de digitação apontado pelo emitente.',
      alteracoes: [
        { campo: 'descricao', antes: 'descrição antiga', depois: 'descrição corrigida' },
      ],
    },
    ip: '10.0.0.9',
  },
};

/**
 * As chaves que o `data` da verificação pode conter: a seção 3 do FOR 004 mais
 * o `status`. Nem uma a mais. `numeroRacLegado` saiu em §8 (T11.3) — a
 * verificação não o grava mais.
 */
const CHAVES_DA_SECAO_3 = [
  'assinadoRgqEm',
  'dataReinspecao',
  'observacoes',
  'rgqId',
  'solucaoAdequada',
  'status',
];

describe('registrarVerificacao', () => {
  beforeEach(() => {
    rncDb.updateMany.mockResolvedValue({ count: 1 });
  });

  it('grava a seção 3 e o status de destino recebido', async () => {
    const confirmado = await registrarVerificacao(DADOS_VERIFICACAO);

    expect(confirmado).toBe(true);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // A seção 3 inteira (§5.7), campo a campo. `assinadoRgqEm` é o carimbo que
    // fecha o documento — é ele que o `CarimboAssinatura` exibe no detalhe e no
    // FOR 004 impresso (E9).
    expect(argumento.data).toMatchObject({
      status: 'ENCERRADA_EFICAZ',
      rgqId: 'u-rgq',
      dataReinspecao: REINSPECAO,
      solucaoAdequada: true,
      observacoes: 'Reinspeção conforme, sem reincidência.',
      assinadoRgqEm: ASSINADO_RGQ_EM,
    });

    // §8 (T11.3): a verificação não grava mais `numeroRacLegado` — ele nem
    // aparece na carga. O vínculo com o RAC é `Rac.rncOrigemId`.
    expect(argumento.data).not.toHaveProperty('numeroRacLegado');

    expect(rncDb.update).not.toHaveBeenCalled();
  });

  it('o destino vem de quem chama, não de um literal daqui', async () => {
    await registrarVerificacao({
      ...DADOS_VERIFICACAO,
      solucaoAdequada: false,
      statusDestino: 'ENCERRADA_INEFICAZ',
    });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // T7.4, o ponto da épica: a MESMA função grava os dois desfechos de §5.7,
    // porque quem decide é `transicao()` no core. Um literal aqui dentro obrigaria
    // ou uma segunda função, ou um `if` sobre `solucaoAdequada` — que é a regra
    // de domínio migrando para a camada de dados. §8 (T11.3): sem número na carga.
    expect(argumento.data.status).toBe('ENCERRADA_INEFICAZ');
    expect(argumento.data.solucaoAdequada).toBe(false);
  });

  it('condiciona a escrita ao estado esperado', async () => {
    await registrarVerificacao(DADOS_VERIFICACAO);

    const argumento = primeiroArgumento<{ where: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // `toEqual` e não `toMatchObject`: o `where` é a guarda inteira. Uma
    // condição a menos (só o `id`) transforma a escrita condicional em escrita
    // incondicional, que é exatamente o que `update` já faria — e encerraria uma
    // RNC que outro RGQ acabou de cancelar.
    expect(argumento.where).toEqual({
      id: 'rnc-1',
      status: 'AGUARDANDO_VERIFICACAO',
    });
  });

  it('devolve false quando o estado mudou entre ler e gravar', async () => {
    rncDb.updateMany.mockResolvedValue({ count: 0 });

    // Falha esperada, não excepcional: a RNC foi cancelada entre a leitura (para
    // autorizar) e esta escrita. Quem chama transforma isso em mensagem; lançar
    // aqui viraria erro 500 numa disputa banal.
    await expect(registrarVerificacao(DADOS_VERIFICACAO)).resolves.toBe(false);
  });

  it('não deixa campo de outra seção entrar na carga', async () => {
    await registrarVerificacao({
      ...DADOS_VERIFICACAO,
      // Chave que não é coluna da seção 3 — o formato de erro que uma carga
      // montada por espalhamento (`{ ...dados }`) produziria.
      descricaoDisposicao: 'tratativa de outra seção',
    } as unknown as typeof DADOS_VERIFICACAO);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // As chaves EXATAS, não só a ausência da intrusa: a seção 1 está assinada
    // pelo emitente e a 2 pelo responsável (§3 — campo assinado não é editável),
    // e a verificação é a última escrita do documento. O que escapasse daqui não
    // teria mais nenhuma etapa para ser corrigido.
    expect(Object.keys(argumento.data).sort()).toEqual(CHAVES_DA_SECAO_3);
    expect(JSON.stringify(argumento.data)).not.toContain('tratativa de outra seção');
  });
});

describe('cancelarRnc', () => {
  beforeEach(() => {
    rncDb.updateMany.mockResolvedValue({ count: 1 });
  });

  it('cancela a partir de qualquer estado em aberto', async () => {
    const confirmado = await cancelarRnc(DADOS_CANCELAMENTO);

    expect(confirmado).toBe(true);

    const argumento = primeiroArgumento<{
      where: { id?: unknown; status?: { in?: unknown } };
    }>(rncDb.updateMany);

    expect(argumento.where.id).toBe('rnc-1');

    // Comparado com a CONSTANTE do core, e não com três literais escritos à mão:
    // é assim que "qualquer não encerrado" (§6) vira `where` sem criar a quarta
    // cópia da partição. Um status novo classificado como "em aberto" entra aqui
    // sozinho; reescrito à mão, ficaria de fora e ninguém saberia.
    expect(argumento.where.status?.in).toEqual([...STATUS_EM_ABERTO]);

    // Não vacuosidade da asserção acima: a partição tem os três estados vivos, e
    // nenhum encerrado. Um `STATUS_EM_ABERTO` vazio faria o `toEqual` passar
    // contra um `in: []` — que não cancelaria nada.
    expect(STATUS_EM_ABERTO).toHaveLength(3);
    expect(argumento.where.status?.in).not.toContain('ENCERRADA_EFICAZ');

    expect(rncDb.update).not.toHaveBeenCalled();
  });

  it('grava quem cancelou, quando e por quê', async () => {
    await cancelarRnc(DADOS_CANCELAMENTO);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(
      rncDb.updateMany,
    );

    // Decisão 4 do plano — desvio consciente do modelo de §7. §6 exige
    // justificativa, e uma justificativa que não é gravada não é justificativa.
    // Guardá-la só no `LogAuditoria` (a) depende de T8.1 e (b) obrigaria o
    // detalhe a ler o log para explicar por que o documento está cancelado.
    expect(argumento.data).toMatchObject({
      status: 'CANCELADA',
      canceladoPorId: 'u-rgq',
      canceladoEm: CANCELADO_EM,
      justificativaCancelamento: 'Aberta em duplicidade da 0012/2026.',
    });

    // E os campos da seção 3 continuam intocados: reaproveitar
    // `rgqId`/`assinadoRgqEm`/`observacoes` faria o cancelamento aparecer como
    // verificação de eficácia no detalhe e no FOR 004 impresso (E9).
    const chaves = Object.keys(argumento.data);
    for (const campo of ['rgqId', 'assinadoRgqEm', 'observacoes', 'numeroRacLegado']) {
      expect(chaves).not.toContain(campo);
    }
  });

  it('devolve false quando nenhuma linha casou com a partição', async () => {
    rncDb.updateMany.mockResolvedValue({ count: 0 });

    // T7.3, "bloqueio em RNC já encerrado": nenhuma linha casou com o `in` da
    // partição, porque o status já é terminal. É a MESMA guarda que protege a
    // corrida (dois RGQ cancelando ao mesmo tempo) — e ela responde `false`, que
    // a action transforma em mensagem, nunca em sucesso silencioso.
    await expect(cancelarRnc(DADOS_CANCELAMENTO)).resolves.toBe(false);
  });
});

/**
 * As quatro escritas de estado viraram transacionais (E8 · T8.1).
 *
 * `updateMany` + `logAuditoria.create` dentro de uma `$transaction`, e o log
 * **só** quando `count === 1`. A ordem importa e é conferida pelo retrato de
 * `dentroDaTransacao`: uma implementação que gravasse o log antes do
 * `updateMany` registraria uma designação que a guarda otimista recusou.
 */
describe('escritas de estado — o log entra na transação', () => {
  beforeEach(() => {
    rncDb.updateMany.mockResolvedValue({ count: 1 });
  });

  it('a designação grava o log só quando o updateMany casou', async () => {
    const confirmado = await designarResponsavel(DADOS_DESIGNACAO);

    expect(confirmado).toBe(true);
    expect(logDb().create).toHaveBeenCalledTimes(1);

    // A escrita e o log no MESMO escopo transacional: o retrato é tirado ao fim
    // do callback, então um log gravado fora apareceria aqui como zero.
    expect(transacao()).toHaveBeenCalledTimes(1);
    expect(dentroDaTransacao?.updateMany).toBe(1);
    expect(dentroDaTransacao?.logCreate).toBe(1);

    const dados = dadosDoLog();
    expect(dados).toMatchObject({
      rncId: 'rnc-1',
      usuarioId: 'u-rgq',
      acao: AcaoAuditoria.RNC_DESIGNADA,
      ip: '10.0.0.7',
    });

    // O `detalhe` carrega o **nome**, não só o id: a linha do tempo precisa
    // continuar legível anos depois, sem depender de join com um cadastro que
    // pode ter sido inativado (§2 — usuário nunca é excluído).
    expect(JSON.stringify(dados.detalhe)).toContain('Maria Souza');
  });

  it('a designação NÃO grava log quando o estado mudou no meio', async () => {
    rncDb.updateMany.mockResolvedValue({ count: 0 });

    const confirmado = await designarResponsavel(DADOS_DESIGNACAO);

    // A invariante central de T8.1: o log conta o que **aconteceu**, não o que
    // foi tentado. Outro RGQ designou primeiro, ou a RNC foi cancelada entre
    // ler e gravar — nada mudou no documento, então nada entra na trilha.
    expect(confirmado).toBe(false);
    expect(logDb().create).not.toHaveBeenCalled();
  });

  it('a tratativa registra o log e a recusa não registra nada', async () => {
    await registrarTratativa(DADOS_TRATATIVA);

    expect(dadosDoLog()).toMatchObject({
      rncId: 'rnc-1',
      usuarioId: 'u-maria',
      acao: AcaoAuditoria.TRATATIVA_REGISTRADA,
    });
    expect(dentroDaTransacao?.logCreate).toBe(1);

    vi.clearAllMocks();
    instrumentarTransacao();
    (logDb().create as Mock).mockResolvedValue({ id: 'log-2' });
    // O RGQ redesignou enquanto a pessoa preenchia o formulário: o `where`
    // deixou de casar pelo `responsavelId`.
    rncDb.updateMany.mockResolvedValue({ count: 0 });

    await expect(registrarTratativa(DADOS_TRATATIVA)).resolves.toBe(false);
    expect(logDb().create).not.toHaveBeenCalled();
  });

  it('a verificação registra o desfecho no detalhe', async () => {
    await registrarVerificacao({
      ...DADOS_VERIFICACAO,
      solucaoAdequada: false,
      statusDestino: 'ENCERRADA_INEFICAZ',
      auditoria: {
        ...DADOS_VERIFICACAO.auditoria,
        detalhe: {
          desfecho: 'ENCERRADA_INEFICAZ',
          solucaoAdequada: false,
        },
      },
    });

    const detalhe = dadosDoLog().detalhe as Record<string, unknown>;

    // O desfecho fica na trilha porque é o que liga esta RNC ao ciclo de ação
    // corretiva (§12) — e não há reabertura para reconstituí-lo (§3). §8 (T11.3):
    // sem número digitado; o vínculo é `Rac.rncOrigemId`.
    expect(detalhe.desfecho).toBe('ENCERRADA_INEFICAZ');
    expect(dadosDoLog().acao).toBe(AcaoAuditoria.VERIFICACAO_REGISTRADA);
  });

  it('o cancelamento registra o estado de origem', async () => {
    await cancelarRnc(DADOS_CANCELAMENTO);

    const dados = dadosDoLog();
    const detalhe = dados.detalhe as Record<string, unknown>;

    // De onde a RNC saiu é a informação que o documento **não** guarda: depois
    // do cancelamento, `status` é `CANCELADA` e ponto. Sem o log, não há como
    // saber se ela foi cancelada antes ou depois de designada.
    expect(detalhe.statusAnterior).toBe('ABERTA');
    expect(detalhe.justificativa).toBe('Aberta em duplicidade da 0012/2026.');
    expect(dados.acao).toBe(AcaoAuditoria.RNC_CANCELADA);
    expect(dentroDaTransacao?.logCreate).toBe(1);
  });

  it('nenhuma escrita de RNC grava senha no log', async () => {
    // A guarda é `garantirSemSegredo`, dentro de `registrarAuditoria`: chave de
    // senha no `detalhe` **lança**, e a transação inteira é desfeita. Vale para
    // as três escritas que nascem de uma assinatura (§4).
    const comSenha = { detalhe: { senha: 'senha-em-claro' } };

    await expect(
      criarRnc({
        ...DADOS_ABERTURA,
        auditoria: { ...DADOS_ABERTURA.auditoria, ...comSenha },
      }),
    ).rejects.toThrow();

    await expect(
      registrarTratativa({
        ...DADOS_TRATATIVA,
        auditoria: { ...DADOS_TRATATIVA.auditoria, ...comSenha },
      }),
    ).rejects.toThrow();

    await expect(
      registrarVerificacao({
        ...DADOS_VERIFICACAO,
        auditoria: { ...DADOS_VERIFICACAO.auditoria, ...comSenha },
      }),
    ).rejects.toThrow();

    // Nada foi gravado no log. Uma senha em jsonb append-only é irreversível: o
    // trigger de `log_auditoria_append_only` recusa `UPDATE` e `DELETE`.
    expect(logDb().create).not.toHaveBeenCalled();
  });
});

/**
 * Correção pós-assinatura (E8 · T8.3) — a sexta escrita de `Rnc`.
 *
 * É a única que **não muda `status`**: `CORRIGIR` não é transição (§3, sem
 * reabertura). O `statusEsperado` está no `where` mesmo assim — não para
 * transicionar, mas porque uma correção enviada de uma tela que já envelheceu
 * não pode gravar por cima de um encerramento que aconteceu no meio.
 */
describe('corrigirRnc', () => {
  beforeEach(() => {
    rncDb.updateMany.mockResolvedValue({ count: 1 });
  });

  it('grava só os campos recebidos', async () => {
    const confirmado = await corrigirRnc(DADOS_CORRECAO);

    expect(confirmado).toBe(true);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(rncDb.updateMany);

    // Só o campo que o RGQ mudou. A carga vem da action já filtrada por
    // `camposCorrigiveis`; um espalhamento aqui poria `status` e carimbo de
    // assinatura ao alcance de uma chamada direta.
    expect(Object.keys(argumento.data)).toEqual(['descricao']);
    expect(argumento.data.descricao).toBe('descrição corrigida');

    // E `status` NÃO é escrito: corrigir conserta registro, não decisão.
    expect(argumento.data.status).toBeUndefined();

    expect(argumento.where).toEqual({ id: 'rnc-1', status: 'ENCERRADA_EFICAZ' });
    expect(rncDb.update).not.toHaveBeenCalled();
  });

  it('recusa quando o status mudou entre ler e gravar', async () => {
    rncDb.updateMany.mockResolvedValue({ count: 0 });

    const confirmado = await corrigirRnc(DADOS_CORRECAO);

    expect(confirmado).toBe(false);
    expect(logDb().create).not.toHaveBeenCalled();
  });

  it('grava a correção e o log na mesma transação', async () => {
    await corrigirRnc(DADOS_CORRECAO);

    expect(transacao()).toHaveBeenCalledTimes(1);
    expect(dentroDaTransacao?.updateMany).toBe(1);
    expect(dentroDaTransacao?.logCreate).toBe(1);

    const dados = dadosDoLog();
    expect(dados).toMatchObject({
      rncId: 'rnc-1',
      usuarioId: 'u-rgq',
      acao: AcaoAuditoria.RNC_CORRIGIDA,
    });

    const detalhe = dados.detalhe as { alteracoes?: unknown; justificativa?: unknown };

    // O antes/depois completo (§9 e T8.3) mais a justificativa de §6: o
    // documento guarda só o valor novo, então a trilha é o **único** lugar onde
    // o valor anterior sobrevive.
    expect(detalhe.justificativa).toBe('Erro de digitação apontado pelo emitente.');
    expect(detalhe.alteracoes).toEqual([
      { campo: 'descricao', antes: 'descrição antiga', depois: 'descrição corrigida' },
    ]);
  });
});
