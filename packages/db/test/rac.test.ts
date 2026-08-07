import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { prisma } from '../src/cliente';
import {
  cancelarRac,
  concluirAcaoRac,
  criarRac,
  registrarAcaoImediataRac,
  registrarConclusaoTratamentoRac,
  verificarRac,
} from '../src/rac';

import type { DelegateMock, PrismaMock } from './prisma-mock';

/**
 * Testes TDD das escritas do RAC (@rnc/db, src/rac) — E11 (numeração e
 * tratamento) + **E12** (auditoria, verificação, cancelamento, conclusão de
 * ação e Nova Ação encadeada).
 *
 * Escopo do módulo RAC §6: série própria (`RAC 0001/2026`), sequencial gerado
 * dentro da transação com trava `4712` (distinta da `4711` do RNC). E §9: a
 * verificação encerra, o cancelamento exige justificativa, a conclusão de ação
 * marca a linha, e a Nova Ação é um RAC novo encadeado (`novaAcaoDeId`).
 *
 * **A trilha de auditoria do RAC nasce aqui (E12).** Em E11 nenhuma escrita de
 * RAC deixava log (a coluna `LogAuditoria.racId` ainda não existia). Agora TODAS
 * gravam a linha do log **na mesma transação** da escrita, depois de a guarda
 * otimista confirmar (`count === 1`) — nunca antes, nunca em duas transações.
 *
 * O Prisma vem do mock central `createPrismaMock()` (nunca mock inline).
 * `RAC_SEQ_INICIAL` é injetado com `vi.stubEnv` (lido em runtime a cada criação).
 */

vi.mock('../src/cliente', async () => {
  const { createPrismaMock } = await import('./prisma-mock');
  return { prisma: createPrismaMock() };
});

const clienteDb = prisma as unknown as PrismaMock;
const racDb = prisma.rac as unknown as DelegateMock;
const racAcaoDb = prisma.racAcao as unknown as DelegateMock;
const logDb = () => clienteDb.logAuditoria as unknown as DelegateMock;
const executeRaw = () => clienteDb.$executeRaw as Mock;
const transacao = () => clienteDb.$transaction as Mock;

/** Instante da abertura: 21/07/2026 14:30 em São Paulo — ano 2026 sem ambiguidade. */
const ABERTURA = new Date('2026-07-21T14:30:00-03:00');
/** Dia inteiro da detecção, já ancorado ao meio-dia UTC pelo domínio. */
const DETECCAO = new Date('2026-07-20T12:00:00.000Z');

/** Carimbo genérico das escritas — a `acao` é escolhida pela action (§9). */
function auditoria(acao: string) {
  return { usuarioId: 'u-rgq', acao, detalhe: { por: 'Ana Lima' }, ip: '127.0.0.1' };
}

/**
 * Carimbo da abertura. Como no RNC, a action escolhe a `acao` (RAC_ABERTO na
 * abertura simples, RAC_NOVA_ACAO ao encadear) e `criarRac` funde o `numero`.
 */
const AUDITORIA_ABERTURA = auditoria('RAC_ABERTO');

/** Abertura de RAC direto (sem RNC de origem) — o caso comum do §5.2. */
const DADOS_ABERTURA_RAC = {
  dataDeteccao: DETECCAO,
  dataAbertura: ABERTURA,
  responsavelProcessoId: 'u-resp',
  responsavelProcessoSetorId: 's-producao',
  formaDeteccao: 'AUDITORIA_INTERNA' as const,
  formaDeteccaoRef: 'AI-2026-03',
  descricaoNc: 'Não conformidade reincidente na etapa de solda.',
  abrangencia: 'Linha 2, turno da tarde.',
  auditoria: AUDITORIA_ABERTURA,
};

function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

function ordemDaPrimeiraChamada(mock: Mock): number {
  const ordem = mock.mock.invocationCallOrder[0];
  if (ordem === undefined) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return ordem;
}

/**
 * Retrato de quantas chamadas já tinham acontecido quando o callback da
 * transação terminou. Distingue "rodou dentro da transação" de "rodou depois que
 * ela abriu" — o log tem de entrar na MESMA transação da escrita.
 */
let dentroDaTransacao: {
  executeRaw: number;
  findFirst: number;
  create: number;
  logCreate: number;
} | null = null;

function instrumentarTransacao(): void {
  transacao().mockImplementation(async (argumento: unknown) => {
    if (typeof argumento !== 'function') {
      return Promise.all(argumento as readonly unknown[]);
    }

    const retorno = await (argumento as (tx: PrismaMock) => unknown)(clienteDb);

    dentroDaTransacao = {
      executeRaw: executeRaw().mock.calls.length,
      findFirst: racDb.findFirst.mock.calls.length,
      create: racDb.create.mock.calls.length,
      logCreate: (logDb().create as Mock).mock.calls.length,
    };

    return retorno;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('RAC_SEQ_INICIAL', '');
  dentroDaTransacao = null;
  instrumentarTransacao();

  racDb.findFirst.mockResolvedValue(null);
  racDb.create.mockImplementation(async (argumento: unknown) => ({
    id: 'rac-novo',
    ...((argumento as { data?: Record<string, unknown> })?.data ?? {}),
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('criarRac — numeração', () => {
  it('gera RAC 0001/2026 na primeira RAC do ano', async () => {
    racDb.findFirst.mockResolvedValue(null);

    await criarRac(DADOS_ABERTURA_RAC);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(racDb.create);
    expect(argumento.data).toMatchObject({
      sequencial: 1,
      numero: 'RAC 0001/2026',
      ano: 2026,
      status: 'ABERTO',
    });
  });

  it('gera o próximo sequencial quando já há RAC no ano', async () => {
    racDb.findFirst.mockResolvedValue({ sequencial: 4 });

    await criarRac(DADOS_ABERTURA_RAC);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(racDb.create);
    expect(argumento.data).toMatchObject({ sequencial: 5, numero: 'RAC 0005/2026' });
  });

  it('respeita o RAC_SEQ_INICIAL elevado', async () => {
    vi.stubEnv('RAC_SEQ_INICIAL', '250');
    racDb.findFirst.mockResolvedValue(null);

    await criarRac(DADOS_ABERTURA_RAC);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(racDb.create);
    expect(argumento.data).toMatchObject({ sequencial: 250, numero: 'RAC 0250/2026' });
  });

  it('consulta o último sequencial filtrando pelo ano em ordem decrescente', async () => {
    await criarRac(DADOS_ABERTURA_RAC);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      orderBy: Record<string, unknown>;
    }>(racDb.findFirst);

    expect(argumento.where).toMatchObject({ ano: 2026 });
    expect(argumento.orderBy).toMatchObject({ sequencial: 'desc' });
  });
});

describe('criarRac — trava por ano, distinta da série do RNC', () => {
  it('serializa com pg_advisory_xact_lock(4712::int, ano::int)', async () => {
    await criarRac(DADOS_ABERTURA_RAC);

    expect(executeRaw()).toHaveBeenCalledTimes(1);
    expect(ordemDaPrimeiraChamada(executeRaw())).toBeLessThan(
      ordemDaPrimeiraChamada(racDb.findFirst),
    );
    expect(dentroDaTransacao?.executeRaw).toBe(1);

    const chamada = executeRaw().mock.calls[0];
    if (!chamada) throw new Error('esperava a trava de numeração, e não houve nenhuma');

    const [trechos, ...valores] = chamada as [readonly string[], ...unknown[]];
    expect(trechos.join('')).toContain('pg_advisory_xact_lock');
    expect(valores).toContain(4712);
    expect(valores).not.toContain(4711);
    expect(valores).toContain(2026);

    for (const trecho of trechos.slice(1)) {
      expect(trecho).toMatch(/^::int\b/);
    }
  });
});

describe('criarRac — gravação', () => {
  it('fixa o status ABERTO no servidor, nunca vindo do input', async () => {
    await criarRac({
      ...DADOS_ABERTURA_RAC,
      status: 'ENCERRADO_EFICAZ',
    } as unknown as typeof DADOS_ABERTURA_RAC);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(racDb.create);
    expect(argumento.data.status).toBe('ABERTO');
  });

  it('grava a abertura campo a campo, sem vínculos quando o RAC é direto', async () => {
    await criarRac(DADOS_ABERTURA_RAC);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(racDb.create);

    expect(argumento.data).toMatchObject({
      dataDeteccao: DETECCAO,
      dataAbertura: ABERTURA,
      responsavelProcessoId: 'u-resp',
      responsavelProcessoSetorId: 's-producao',
      formaDeteccao: 'AUDITORIA_INTERNA',
      formaDeteccaoRef: 'AI-2026-03',
      descricaoNc: 'Não conformidade reincidente na etapa de solda.',
      abrangencia: 'Linha 2, turno da tarde.',
    });

    // RAC direto: sem RNC de origem e sem RAC pai. Ausência EXPLÍCITA (`null`).
    expect(argumento.data.rncOrigemId).toBeNull();
    expect(argumento.data.novaAcaoDeId).toBeNull();
  });

  it('grava o vínculo com o RNC de origem quando informado', async () => {
    await criarRac({ ...DADOS_ABERTURA_RAC, rncOrigemId: 'rnc-42' });

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(racDb.create);
    expect(argumento.data.rncOrigemId).toBe('rnc-42');
  });
});

describe('criarRac — auditoria (E12) e Nova Ação encadeada', () => {
  it('abertura simples loga RAC_ABERTO com o número fundido, na mesma transação', async () => {
    await criarRac(DADOS_ABERTURA_RAC);

    expect(transacao()).toHaveBeenCalledTimes(1);
    // A trilha do RAC nasce aqui: `criarRac` deixou de ser a escrita sem log.
    expect(dentroDaTransacao?.logCreate).toBe(1);

    const argumento = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(argumento.data).toMatchObject({
      racId: 'rac-novo',
      usuarioId: 'u-rgq',
      acao: 'RAC_ABERTO',
    });
    // O `numero` é fundido no detalhe DENTRO da transação — só existe depois do
    // `create` (numeração transacional).
    expect(argumento.data.detalhe).toMatchObject({ numero: 'RAC 0001/2026' });
    // A linha do RAC não carrega `rncId`: é auditoria de RAC (`racId`).
    expect(argumento.data.rncId ?? null).toBeNull();
  });

  it('Nova Ação grava novaAcaoDeId e loga RAC_NOVA_ACAO', async () => {
    // Reprovar não reabre — encadeia: um RAC novo apontando para o pai (§4). A
    // action escolhe RAC_NOVA_ACAO; `criarRac` grava o FK e funde o número.
    await criarRac({
      ...DADOS_ABERTURA_RAC,
      novaAcaoDeId: 'rac-pai',
      auditoria: auditoria('RAC_NOVA_ACAO'),
    });

    const criacao = primeiroArgumento<{ data: Record<string, unknown> }>(racDb.create);
    expect(criacao.data.novaAcaoDeId).toBe('rac-pai');

    const log = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(log.data.acao).toBe('RAC_NOVA_ACAO');
    expect(log.data.racId).toBe('rac-novo');
    // O número é fundido também na Nova Ação.
    expect(log.data.detalhe).toMatchObject({ numero: 'RAC 0001/2026' });
  });

  it('recusa criar com RAC_SEQ_INICIAL inválido, antes de qualquer escrita', async () => {
    vi.stubEnv('RAC_SEQ_INICIAL', '0');

    await expect(criarRac(DADOS_ABERTURA_RAC)).rejects.toThrow(/RAC_SEQ_INICIAL/);

    expect(racDb.create).not.toHaveBeenCalled();
    expect(logDb().create).not.toHaveBeenCalled();
  });
});

/**
 * As duas escritas do tratamento (E11) — agora **com trilha** (E12).
 *
 * Guarda otimista (`updateMany` com o estado esperado e o
 * `responsavelProcessoId` no `where` + `count === 1`), `RacAcao` criadas na mesma
 * transação, e o log **depois** de a guarda confirmar.
 */
const DADOS_ETAPA1 = {
  racId: 'rac-1',
  responsavelProcessoId: 'u-resp',
  acoesImediatas: [
    {
      descricao: 'Isolar o lote afetado.',
      responsavelId: 'u-op',
      prazo: new Date('2026-07-25T12:00:00.000Z'),
    },
    {
      descricao: 'Avisar o cliente.',
      responsavelId: 'u-com',
      prazo: new Date('2026-07-24T12:00:00.000Z'),
    },
  ],
  acaoImediataEficaz: false,
  analiseResponsavelId: 'u-resp',
  analiseData: new Date('2026-07-20T12:00:00.000Z'),
  analiseObs: 'Contenção insuficiente na reinspeção.',
  statusEsperado: 'ABERTO' as const,
  statusDestino: 'EM_TRATAMENTO' as const,
  auditoria: auditoria('RAC_ACAO_IMEDIATA_REGISTRADA'),
};

const DADOS_ETAPA2 = {
  racId: 'rac-1',
  responsavelProcessoId: 'u-resp',
  causaRaiz: 'Falta de padrão de parâmetro de solda no setup.',
  acoesCorretivas: [
    {
      descricao: 'Criar instrução de trabalho para o setup.',
      responsavelId: 'u-eng',
      setorId: 's-engenharia',
      prazo: new Date('2026-08-15T12:00:00.000Z'),
    },
  ],
  atualizarRiscos: true,
  podeOutrosProcessos: false,
  podeOutrosProcessosDesc: undefined,
  necessitaMudancaSg: false,
  assinadoResponsavelProcessoEm: new Date('2026-07-21T17:30:00.000Z'),
  statusEsperado: 'EM_TRATAMENTO' as const,
  statusDestino: 'AGUARDANDO_VERIFICACAO' as const,
  auditoria: auditoria('RAC_TRATAMENTO_CONCLUIDO'),
};

describe('registrarAcaoImediataRac — etapa 1', () => {
  beforeEach(() => {
    racDb.updateMany.mockResolvedValue({ count: 1 });
    racAcaoDb.create.mockResolvedValue({ id: 'ra-nova' });
  });

  it('grava a análise, cria as ações imediatas, vai para EM_TRATAMENTO e loga', async () => {
    const ok = await registrarAcaoImediataRac(DADOS_ETAPA1);

    expect(ok).toBe(true);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(racDb.updateMany);

    expect(argumento.where).toMatchObject({
      id: 'rac-1',
      status: 'ABERTO',
      responsavelProcessoId: 'u-resp',
    });
    expect(argumento.data).toMatchObject({
      status: 'EM_TRATAMENTO',
      acaoImediataEficaz: false,
      analiseResponsavelId: 'u-resp',
      analiseData: DADOS_ETAPA1.analiseData,
    });

    expect(racAcaoDb.create).toHaveBeenCalledTimes(2);
    // Não basta contar 2 linhas — ancoramos o conteúdo (racId, tipo IMEDIATA e
    // os campos da 1ª ação), senão duas linhas com dados trocados passariam.
    const primeiraAcao = (racAcaoDb.create.mock.calls[0]?.[0] ?? {}) as {
      data: Record<string, unknown>;
    };
    expect(primeiraAcao.data).toMatchObject({
      racId: 'rac-1',
      tipo: 'IMEDIATA',
      descricao: 'Isolar o lote afetado.',
      responsavelId: 'u-op',
      prazo: DADOS_ETAPA1.acoesImediatas[0].prazo,
    });

    // E agora deixa trilha (E12): RAC_ACAO_IMEDIATA_REGISTRADA, com `racId`.
    expect(logDb().create).toHaveBeenCalledTimes(1);
    const log = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(log.data).toMatchObject({ racId: 'rac-1', acao: 'RAC_ACAO_IMEDIATA_REGISTRADA' });

    expect(transacao()).toHaveBeenCalledTimes(1);
  });

  it('a guarda otimista recusa a etapa 1 quando o estado mudou, e não loga', async () => {
    racDb.updateMany.mockResolvedValue({ count: 0 });

    const ok = await registrarAcaoImediataRac(DADOS_ETAPA1);

    expect(ok).toBe(false);
    expect(racAcaoDb.create).not.toHaveBeenCalled();
    // Log só do que aconteceu: nada mudou → nada é registrado.
    expect(logDb().create).not.toHaveBeenCalled();
  });
});

describe('registrarConclusaoTratamentoRac — etapa 2', () => {
  beforeEach(() => {
    racDb.updateMany.mockResolvedValue({ count: 1 });
    racAcaoDb.create.mockResolvedValue({ id: 'ra-nova' });
  });

  it('assinada, grava a causa raiz, cria as corretivas, vai para AGUARDANDO_VERIFICACAO e loga', async () => {
    // Caminho feliz — absorve o **caso 9** do plano (correção de 05/08/2026) e
    // **substitui** o removido `eficaz não cria ações corretivas nem grava causa
    // raiz`: a causa raiz (campo 5) e as ações corretivas (campo 6) existem em TODO
    // tratamento concluído, eficaz ou não, e a escrita não tem mais trilha
    // alternativa (nada de `?? null` na causa raiz, nada de lista vazia). A
    // obrigatoriedade em si é do schema em `@rnc/core`.
    const ok = await registrarConclusaoTratamentoRac(DADOS_ETAPA2);

    expect(ok).toBe(true);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(racDb.updateMany);

    expect(argumento.where).toMatchObject({
      id: 'rac-1',
      status: 'EM_TRATAMENTO',
      responsavelProcessoId: 'u-resp',
    });
    expect(argumento.data).toMatchObject({
      status: 'AGUARDANDO_VERIFICACAO',
      causaRaiz: DADOS_ETAPA2.causaRaiz,
      assinadoResponsavelProcessoEm: DADOS_ETAPA2.assinadoResponsavelProcessoEm,
    });

    expect(racAcaoDb.create).toHaveBeenCalledTimes(1);

    // A corretiva é a única linha do plano que carrega SETOR (campo 6); a imediata
    // (campo 3) não tem. O `tipo` é o que separa as duas na mesma tabela.
    const criacao = primeiroArgumento<{ data: Record<string, unknown> }>(racAcaoDb.create);
    expect(criacao.data).toMatchObject({
      racId: DADOS_ETAPA2.racId,
      tipo: 'CORRETIVA',
      descricao: DADOS_ETAPA2.acoesCorretivas[0]?.descricao,
      responsavelId: DADOS_ETAPA2.acoesCorretivas[0]?.responsavelId,
      setorId: DADOS_ETAPA2.acoesCorretivas[0]?.setorId,
      prazo: DADOS_ETAPA2.acoesCorretivas[0]?.prazo,
    });

    const log = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(log.data).toMatchObject({ racId: 'rac-1', acao: 'RAC_TRATAMENTO_CONCLUIDO' });
  });

  it('cria uma linha por ação corretiva informada', async () => {
    // Caso 10 — borda: o laço não colapsa a lista. Com os campos 5 e 6 obrigatórios
    // em todo RAC, esta é a escrita que passa a rodar sempre.
    const acoesCorretivas = [
      ...DADOS_ETAPA2.acoesCorretivas,
      {
        descricao: 'Treinar o turno da tarde no novo padrão.',
        responsavelId: 'u-rh',
        setorId: 's-producao',
        prazo: new Date('2026-08-30T12:00:00.000Z'),
      },
    ];

    const ok = await registrarConclusaoTratamentoRac({ ...DADOS_ETAPA2, acoesCorretivas });

    expect(ok).toBe(true);
    expect(racAcaoDb.create).toHaveBeenCalledTimes(2);

    // Uma linha por ação, na ordem e com o setor de cada uma — não a mesma ação
    // repetida nem a última sobrescrevendo as anteriores.
    const gravadas = racAcaoDb.create.mock.calls.map(
      (chamada) => (chamada[0] as { data: Record<string, unknown> }).data,
    );
    expect(gravadas.map((linha) => linha.descricao)).toEqual(
      acoesCorretivas.map((acao) => acao.descricao),
    );
    expect(gravadas.map((linha) => linha.setorId)).toEqual(
      acoesCorretivas.map((acao) => acao.setorId),
    );
    // Lista de tipos, não `every()` — que seria vacuamente verdadeiro se nenhuma
    // linha tivesse sido criada.
    expect(gravadas.map((linha) => linha.tipo)).toEqual(['CORRETIVA', 'CORRETIVA']);
  });
});

describe('verificarRac — verificação e encerramento (§7.3)', () => {
  const DADOS_VERIFICACAO = {
    racId: 'rac-1',
    rgqId: 'u-rgq',
    implementado: true,
    eficaz: false,
    verificacaoObs: 'Reincidência na reinspeção.',
    assinadoRgqEm: new Date('2026-07-22T10:00:00.000Z'),
    statusEsperado: 'AGUARDANDO_VERIFICACAO' as const,
    statusDestino: 'ENCERRADO_INEFICAZ' as const,
    auditoria: auditoria('RAC_VERIFICADO'),
  };

  it('encerra, grava o campo 10 assinado e loga RAC_VERIFICADO', async () => {
    racDb.updateMany.mockResolvedValue({ count: 1 });

    const ok = await verificarRac({
      ...DADOS_VERIFICACAO,
      eficaz: true,
      statusDestino: 'ENCERRADO_EFICAZ',
    });

    expect(ok).toBe(true);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(racDb.updateMany);

    // Guarda otimista: só verifica o que ainda aguarda verificação.
    expect(argumento.where).toMatchObject({
      id: 'rac-1',
      status: 'AGUARDANDO_VERIFICACAO',
    });
    // O campo 10, campo a campo — o desfecho vem de `transicaoRac`, não daqui.
    expect(argumento.data).toMatchObject({
      status: 'ENCERRADO_EFICAZ',
      rgqId: 'u-rgq',
      implementado: true,
      eficaz: true,
      verificacaoObs: 'Reincidência na reinspeção.',
      assinadoRgqEm: DADOS_VERIFICACAO.assinadoRgqEm,
    });

    const log = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(log.data).toMatchObject({ racId: 'rac-1', acao: 'RAC_VERIFICADO' });
  });

  it('não loga quando o estado mudou entre ler e gravar', async () => {
    racDb.updateMany.mockResolvedValue({ count: 0 });

    const ok = await verificarRac(DADOS_VERIFICACAO);

    expect(ok).toBe(false);
    expect(logDb().create).not.toHaveBeenCalled();
  });
});

describe('cancelarRac — cancelamento pelo RGQ (§9)', () => {
  const DADOS_CANCELAMENTO = {
    racId: 'rac-1',
    canceladoPorId: 'u-rgq',
    canceladoEm: new Date('2026-07-22T11:00:00.000Z'),
    justificativaCancelamento: 'Aberto em duplicidade do RAC 0012/2026.',
    statusDestino: 'CANCELADO' as const,
    auditoria: auditoria('RAC_CANCELADO'),
  };

  it('cancela pela partição em aberto e loga RAC_CANCELADO', async () => {
    racDb.updateMany.mockResolvedValue({ count: 1 });

    const ok = await cancelarRac(DADOS_CANCELAMENTO);

    expect(ok).toBe(true);

    const argumento = primeiroArgumento<{
      where: { id: string; status: { in: string[] } };
      data: Record<string, unknown>;
    }>(racDb.updateMany);

    // "Qualquer não encerrado" (§9) vira `in` da partição — o `in` é o que
    // bloqueia cancelar um RAC já encerrado no banco, e não só na tela.
    expect(argumento.where.id).toBe('rac-1');
    expect(argumento.where.status.in).toEqual(
      expect.arrayContaining(['ABERTO', 'EM_TRATAMENTO', 'AGUARDANDO_VERIFICACAO']),
    );
    expect(argumento.where.status.in).not.toContain('ENCERRADO_EFICAZ');
    expect(argumento.where.status.in).not.toContain('CANCELADO');

    expect(argumento.data).toMatchObject({
      status: 'CANCELADO',
      canceladoPorId: 'u-rgq',
      canceladoEm: DADOS_CANCELAMENTO.canceladoEm,
      justificativaCancelamento: 'Aberto em duplicidade do RAC 0012/2026.',
    });

    const log = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(log.data).toMatchObject({ racId: 'rac-1', acao: 'RAC_CANCELADO' });
  });

  it('não loga quando nada foi cancelado (já encerrado)', async () => {
    racDb.updateMany.mockResolvedValue({ count: 0 });

    const ok = await cancelarRac(DADOS_CANCELAMENTO);

    expect(ok).toBe(false);
    expect(logDb().create).not.toHaveBeenCalled();
  });
});

describe('concluirAcaoRac — marcar uma linha do plano (§7.4)', () => {
  const DADOS_CONCLUSAO = {
    racId: 'rac-1',
    racAcaoId: 'ra-1',
    responsavelId: 'u-op',
    concluidaEm: new Date('2026-07-22T09:00:00.000Z'),
    concluidaPorId: 'u-op',
    auditoria: auditoria('RAC_ACAO_CONCLUIDA'),
  };

  it('marca a ação do responsável num RAC em tratamento e loga', async () => {
    racAcaoDb.updateMany.mockResolvedValue({ count: 1 });

    const ok = await concluirAcaoRac(DADOS_CONCLUSAO);

    expect(ok).toBe(true);

    const argumento = primeiroArgumento<{
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }>(racAcaoDb.updateMany);

    // A guarda FINA fica no `where`: linha certa, dono certo, não concluída, e o
    // RAC ainda em tratamento. É o que impede marcar ação alheia ou fora da hora.
    expect(argumento.where).toMatchObject({
      id: 'ra-1',
      responsavelId: 'u-op',
      concluida: false,
      rac: { status: 'EM_TRATAMENTO' },
    });
    expect(argumento.data).toMatchObject({
      concluida: true,
      concluidaEm: DADOS_CONCLUSAO.concluidaEm,
      concluidaPorId: 'u-op',
    });

    // O log aponta para o RAC (não para a ação): a linha do tempo é do documento.
    const log = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(log.data).toMatchObject({ racId: 'rac-1', acao: 'RAC_ACAO_CONCLUIDA' });
  });

  it('não marca nem loga ação alheia ou já concluída', async () => {
    racAcaoDb.updateMany.mockResolvedValue({ count: 0 });

    const ok = await concluirAcaoRac(DADOS_CONCLUSAO);

    expect(ok).toBe(false);
    expect(logDb().create).not.toHaveBeenCalled();
  });

  /**
   * Guarda de `racId` no `where` (Fase D — fidelidade da trilha).
   *
   * Hoje o `where` do `updateMany` NÃO carrega `racId`, só o `id` da ação. Uma
   * ação do RAC-2, do mesmo responsável, marcada sob o RAC-1 casaria — e a linha
   * do tempo do RAC-1 registraria uma conclusão que não é dele. Amarrar `racId`
   * ao `where` fecha isso. O mock filtra as linhas pelo `where` recebido, então o
   * caso é vermelho enquanto a coluna não entra no filtro (o `racId` cruzado
   * casaria e devolveria `count 1`).
   */
  type LinhaAcao = {
    id: string;
    racId: string;
    responsavelId: string;
    concluida: boolean;
    racStatus: string;
  };

  function updateManyFiltrando(linha: LinhaAcao): void {
    racAcaoDb.updateMany.mockImplementation(async (arg: unknown) => {
      const where = (arg as { where: Record<string, unknown> }).where;
      const statusEsperado = (where.rac as { status?: string } | undefined)?.status;
      const casa =
        (where.id === undefined || where.id === linha.id) &&
        (where.racId === undefined || where.racId === linha.racId) &&
        (where.responsavelId === undefined || where.responsavelId === linha.responsavelId) &&
        (where.concluida === undefined || where.concluida === linha.concluida) &&
        (statusEsperado === undefined || statusEsperado === linha.racStatus);
      return { count: casa ? 1 : 0 };
    });
  }

  it('não conclui ação de outro RAC quando o racId é cruzado', async () => {
    // A ação existe no banco, do mesmo responsável e em RAC EM_TRATAMENTO — mas
    // pertence ao RAC-2.
    updateManyFiltrando({
      id: 'ra-do-rac-2',
      racId: 'rac-2',
      responsavelId: 'u-op',
      concluida: false,
      racStatus: 'EM_TRATAMENTO',
    });

    const ok = await concluirAcaoRac({
      ...DADOS_CONCLUSAO,
      racId: 'rac-1', // RAC errado para esta ação
      racAcaoId: 'ra-do-rac-2',
    });

    // Nada foi marcado: o `racId` cruzado não casa com o `where`.
    expect(ok).toBe(false);
    // E o log não registra o que não aconteceu.
    expect(logDb().create).not.toHaveBeenCalled();

    // Prova direta do contrato: o `racId` entra no `where`, ao lado do `id`.
    const argumento = primeiroArgumento<{ where: Record<string, unknown> }>(racAcaoDb.updateMany);
    expect(argumento.where).toMatchObject({ id: 'ra-do-rac-2', racId: 'rac-1' });
  });

  it('conclui a ação do próprio RAC', async () => {
    updateManyFiltrando({
      id: 'ra-do-rac-1',
      racId: 'rac-1',
      responsavelId: 'u-op',
      concluida: false,
      racStatus: 'EM_TRATAMENTO',
    });

    const ok = await concluirAcaoRac({
      ...DADOS_CONCLUSAO,
      racId: 'rac-1',
      racAcaoId: 'ra-do-rac-1',
    });

    expect(ok).toBe(true);

    const argumento = primeiroArgumento<{ where: Record<string, unknown> }>(racAcaoDb.updateMany);
    expect(argumento.where).toMatchObject({ id: 'ra-do-rac-1', racId: 'rac-1' });

    // Marcou e deixou trilha apontando para o RAC certo.
    const log = primeiroArgumento<{ data: Record<string, unknown> }>(logDb().create);
    expect(log.data).toMatchObject({ racId: 'rac-1', acao: 'RAC_ACAO_CONCLUIDA' });
  });
});
