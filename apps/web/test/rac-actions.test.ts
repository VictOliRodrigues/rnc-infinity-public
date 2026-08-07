import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { ErroAutorizacao, MAX_CRIACAO, Papel, StatusRac, StatusRnc, FormaDeteccao } from '@rnc/core';
import {
  criarRac,
  prisma,
  registrarAcaoImediataRac as registrarAcaoImediataRacDb,
  registrarConclusaoTratamentoRac as registrarConclusaoTratamentoRacDb,
} from '@rnc/db';
import { verify } from '@node-rs/argon2';
import { revalidatePath } from 'next/cache';

import { entrar } from '@/app/actions/autenticacao';
import { abrirRac } from '@/app/actions/rac';
import { concluirTratamentoRac, registrarAcaoImediataRac } from '@/app/actions/tratamento-rac';
import { chaveCriacao, limparTudo, registrarFalha } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD das server actions do RAC (@rnc/web) — E11 · T11.2 a T11.5, casos
 * 40 a 46 do plano.
 *
 * Três actions, três decisões do plano:
 *
 * - **`abrirRac` (T11.2/T11.3)** — só o RGQ abre (§11, premissa 1), **sem
 *   assinatura** (a abertura é ato administrativo, como a designação do RNC).
 *   Aceita `rncOrigemId` quando vem de um RNC reprovado.
 * - **`registrarAcaoImediataRac` (etapa 1, T11.4)** — do responsável pelo
 *   processo, **sem assinatura** (a assinatura cobre o tratamento inteiro e
 *   acontece só na etapa 2).
 * - **`concluirTratamentoRac` (etapa 2, T11.5)** — do responsável pelo processo,
 *   **com assinatura** (`assinadoResponsavelProcessoEm`), reusando o mesmo
 *   `confirmarAssinatura` do RNC.
 *
 * Contrato herdado do RNC: **papel/pessoa errados LANÇAM `ErroAutorizacao`;
 * estado errado devolve `{ ok: false }`**. Os erros são ancorados por TIPO.
 *
 * As escritas de `@rnc/db` entram como `vi.fn()` (a guarda otimista tem cobertura
 * em `packages/db/test/rac.test.ts`); `prisma.rac.findFirst` continua real (mock
 * central) porque é por ele que `obterRac` autoriza.
 *
 * **E12:** `abrirRac` passa a montar o `auditoria` (via `carimboAuditoria`) e a
 * aceitar `novaAcaoDeId` — a action escolhe `RAC_ABERTO`/`RAC_NOVA_ACAO`, e o
 * `numero` é fundido dentro de `criarRac` (coberto em `rac.test.ts`).
 *
 * **Correção de regra de 05/08/2026:** a etapa 2 exige causa raiz (campo 5) e ao
 * menos uma ação corretiva (campo 6) em **todo** RAC — a resposta do campo 4
 * (`acaoImediataEficaz`) é registro do resultado da contenção e **não bifurca** o
 * formulário. A action não lê mais a eficácia para montar o schema, e o que o
 * responsável preencheu chega inteiro à camada de dados.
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
    criarRac: vi.fn(),
    registrarAcaoImediataRac: vi.fn(),
    registrarConclusaoTratamentoRac: vi.fn(),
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
// A validação de estado da origem (Fase D) lê o RNC por `obterRnc`, que consulta
// `prisma.rnc.findFirst` sob visibilidade — o RGQ enxerga tudo.
const rncDb = prisma.rnc as unknown as DelegateMock;

const criarRacMock = criarRac as unknown as Mock;
const registrarAcaoImediataRacDbMock = registrarAcaoImediataRacDb as unknown as Mock;
const registrarConclusaoTratamentoRacDbMock = registrarConclusaoTratamentoRacDb as unknown as Mock;
const verifyMock = verify as unknown as Mock;
const revalidatePathMock = revalidatePath as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado';
const SENHA_CORRETA = 'senha-correta';

/** Instante congelado: 21/07/2026 12:00 em São Paulo (15:00 UTC). */
const AGORA = new Date('2026-07-21T15:00:00Z');
const ONTEM_ISO = '2026-07-20';
const PRAZO_ISO = '2026-07-30';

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

/** O RGQ — o único que abre RAC (§11, premissa 1). */
const RGQ = usuario({
  id: 'u-rgq',
  username: 'cqualidade',
  nome: 'Carla Nunes',
  papel: Papel.RGQ,
  setorId: 's-qualidade',
});

/** O responsável pelo processo designado — quem trata e assina. */
const RESPONSAVEL = usuario({
  id: 'u-resp',
  username: 'jsilva',
  nome: 'João Silva',
  setorId: 's-producao',
});

/** Comum não envolvido — enxerga por alguma outra razão, mas não trata. */
const OUTRO = usuario({
  id: 'u-outro',
  username: 'poliveira',
  nome: 'Paula Oliveira',
  setorId: 's-producao',
});

/** Líder de setor — §11: só o RGQ abre. */
const LIDER = usuario({
  id: 'u-lider',
  username: 'mlima',
  nome: 'Marta Lima',
  papel: Papel.LIDER_SETOR,
  setorId: 's-producao',
});

const usuarios = new Map<string, Usuario>();

/** O RAC como `obterRac` o devolve — só o que as actions leem para autorizar. */
type RacNoBanco = {
  id: string;
  numero: string;
  status: StatusRac;
  responsavelProcessoId: string | null;
  acaoImediataEficaz: boolean | null;
};

function comRac(dados: Partial<RacNoBanco> = {}): RacNoBanco {
  const rac: RacNoBanco = {
    id: ID_RAC,
    numero: 'RAC 0007/2026',
    status: StatusRac.ABERTO,
    responsavelProcessoId: RESPONSAVEL.id,
    acaoImediataEficaz: null,
    ...dados,
  };
  racDb.findFirst.mockResolvedValue(rac);
  return rac;
}

/** Entrada válida de abertura (RGQ) — sem senha (a abertura não assina). */
function entradaAbertura(extra: Record<string, unknown> = {}) {
  return {
    dataDeteccao: ONTEM_ISO,
    responsavelProcessoId: RESPONSAVEL.id,
    responsavelProcessoSetorId: RESPONSAVEL.setorId,
    formaDeteccao: FormaDeteccao.AUDITORIA_INTERNA,
    formaDeteccaoRef: 'AI-2026-03',
    descricaoNc: 'Não conformidade reincidente na etapa de solda.',
    abrangencia: 'Linha 2, turno da tarde.',
    ...extra,
  };
}

/** Entrada válida da etapa 1 — sem senha (a etapa 1 não assina). */
function entradaEtapa1(extra: Record<string, unknown> = {}) {
  return {
    racId: ID_RAC,
    acoesImediatas: [
      { descricao: 'Isolar o lote afetado.', responsavelId: 'u-op', prazo: PRAZO_ISO },
    ],
    acaoImediataEficaz: false,
    analiseResponsavelId: RESPONSAVEL.id,
    analiseData: ONTEM_ISO,
    analiseObs: 'Contenção insuficiente.',
    ...extra,
  };
}

/** Causa raiz (campo 5) do formulário — conferida na carga que chega ao banco. */
const CAUSA_RAIZ = 'Falta de padrão de parâmetro de solda no setup.';

/** Ação corretiva (campo 6) do formulário — com setor e prazo em ISO. */
const CORRETIVA = {
  descricao: 'Criar instrução de trabalho para o setup.',
  responsavelId: 'u-eng',
  setorId: 's-engenharia',
  prazo: '2026-08-15',
};

/** Entrada válida da etapa 2 — COM senha (assina) e COM os campos 5 e 6. */
function entradaEtapa2(extra: Record<string, unknown> = {}) {
  return {
    racId: ID_RAC,
    causaRaiz: CAUSA_RAIZ,
    acoesCorretivas: [{ ...CORRETIVA }],
    atualizarRiscos: true,
    podeOutrosProcessos: false,
    necessitaMudancaSg: false,
    senha: SENHA_CORRETA,
    ...extra,
  };
}

function semear(): void {
  usuarios.clear();
  for (const pessoa of [RGQ, RESPONSAVEL, OUTRO, LIDER]) {
    usuarios.set(pessoa.id, pessoa);
  }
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
  // Padrão: nenhum RNC de origem. RAC direto não lê `prisma.rnc`; os casos que
  // testam a origem sobrescrevem este mock DEPOIS de `autenticarComo`.
  rncDb.findFirst.mockResolvedValue(null);

  criarRacMock.mockResolvedValue({ id: 'rac-novo', numero: 'RAC 0007/2026' });
  registrarAcaoImediataRacDbMock.mockResolvedValue(true);
  registrarConclusaoTratamentoRacDbMock.mockResolvedValue(true);
}

function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error('esperava ao menos uma chamada ao mock, e não houve nenhuma');
  }
  return chamada[0] as T;
}

function sucessoDe(resultado: unknown): Record<string, unknown> {
  const valor = resultado as { ok?: unknown };
  if (valor.ok !== true) {
    throw new Error(`esperava { ok: true }, recebido: ${JSON.stringify(resultado)}`);
  }
  return valor as Record<string, unknown>;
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

describe('abrirRac — só o RGQ abre, sem assinatura', () => {
  it('recusa quem não é RGQ', async () => {
    // Caso 40. §11, premissa 1: só o RGQ abre RAC — ao contrário de `abrirRnc`,
    // que é a única sem guarda de papel. Ancorado por TIPO.
    for (const pessoa of [OUTRO, LIDER]) {
      await autenticarComo(pessoa);

      await expect(abrirRac(entradaAbertura())).rejects.toThrow(ErroAutorizacao);
      expect(criarRacMock).not.toHaveBeenCalled();
    }
  });

  it('o RGQ abre direto e recebe o número', async () => {
    // Caso 41 — caminho feliz do §5.2 (RAC direto, sem RNC).
    await autenticarComo(RGQ);

    const resultado = await abrirRac(entradaAbertura());

    const dados = sucessoDe(resultado);
    expect(dados.id).toBe('rac-novo');
    expect(dados.numero).toBe('RAC 0007/2026');

    const carga = primeiroArgumento<Record<string, unknown>>(criarRacMock);

    // Campo a campo (§7.1 e §10), nunca por espalhamento da entrada.
    expect(carga).toMatchObject({
      responsavelProcessoId: RESPONSAVEL.id,
      responsavelProcessoSetorId: RESPONSAVEL.setorId,
      formaDeteccao: FormaDeteccao.AUDITORIA_INTERNA,
      formaDeteccaoRef: 'AI-2026-03',
      descricaoNc: 'Não conformidade reincidente na etapa de solda.',
      abrangencia: 'Linha 2, turno da tarde.',
    });
    // A data vira `Date` (dia inteiro ancorado pelo core) — não viaja como string.
    expect(carga.dataDeteccao).toBeInstanceOf(Date);
    // RAC direto: sem vínculo forjado. `status` não vem da action — é fixado no
    // servidor por `criarRac`.
    expect(carga.rncOrigemId).toBeUndefined();
    expect(carga.status).toBeUndefined();

    // A lista de RAC ganha o novo registro.
    expect(revalidatePathMock).toHaveBeenCalledWith('/rac');
  });

  it('abertura a partir de RNC reprovado grava o vínculo e a forma', async () => {
    // Caso 42 (T11.3 · §5.1/§8). Forma "Registro de Saídas Não Conformes",
    // vínculo ao RNC e descrição pré-preenchida (a tela pré-preenche; a action
    // apenas repassa o que veio).
    await autenticarComo(RGQ);
    // O RNC de origem precisa estar ENCERRADA_INEFICAZ para a abertura prosseguir
    // (Fase D): sem isso, a checagem de estado recusaria antes de gravar.
    rncDb.findFirst.mockResolvedValue({ id: 'rnc-42', status: StatusRnc.ENCERRADA_INEFICAZ });

    await abrirRac(
      entradaAbertura({
        rncOrigemId: 'rnc-42',
        formaDeteccao: FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES,
        // Essa forma não tem parêntese: sem referência.
        formaDeteccaoRef: undefined,
        descricaoNc: 'Descrição herdada do RNC 0012/2026.',
      }),
    );

    const carga = primeiroArgumento<Record<string, unknown>>(criarRacMock);
    expect(carga.rncOrigemId).toBe('rnc-42');
    expect(carga.formaDeteccao).toBe(FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES);
    expect(carga.descricaoNc).toBe('Descrição herdada do RNC 0012/2026.');
  });

  it('a abertura não pede senha', async () => {
    // Caso 43. §4 do módulo mostra DUAS assinaturas (responsável e RGQ), nenhuma
    // na abertura — que é ato administrativo, como a designação do RNC.
    await autenticarComo(RGQ);

    sucessoDe(await abrirRac(entradaAbertura()));

    expect(verifyMock).not.toHaveBeenCalled();
  });
});

describe('abrirRac — validação do RNC de origem (Fase D)', () => {
  it('recusa abrir quando o RNC de origem não está ENCERRADA_INEFICAZ', async () => {
    // §8: o RAC só nasce de um RNC reprovado (encerrado ineficaz). Hoje o
    // `rncOrigemId` cru desce ao banco e um estado errado só quebraria como um
    // 500 de FK; a checagem passa a ser explícita e devolve `{ ok:false }`.
    await autenticarComo(RGQ);
    rncDb.findFirst.mockResolvedValue({ id: 'rnc-origem', status: StatusRnc.ABERTA });

    const resultado = await abrirRac(entradaAbertura({ rncOrigemId: 'rnc-origem' }));

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(criarRacMock).not.toHaveBeenCalled();
  });

  it('recusa abrir quando o RNC de origem não existe ou não é visível', async () => {
    // `obterRnc` devolve `null` tanto para inexistente quanto para fora da
    // visibilidade — a abertura não pode prosseguir em nenhum dos dois.
    await autenticarComo(RGQ);
    rncDb.findFirst.mockResolvedValue(null);

    const resultado = await abrirRac(entradaAbertura({ rncOrigemId: 'rnc-inexistente' }));

    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(criarRacMock).not.toHaveBeenCalled();
  });

  it('abre quando o RNC de origem está ENCERRADA_INEFICAZ', async () => {
    // Caminho feliz do vínculo: origem no estado certo → grava o `rncOrigemId`.
    await autenticarComo(RGQ);
    rncDb.findFirst.mockResolvedValue({ id: 'rnc-origem', status: StatusRnc.ENCERRADA_INEFICAZ });

    const resultado = await abrirRac(
      entradaAbertura({
        rncOrigemId: 'rnc-origem',
        formaDeteccao: FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES,
        formaDeteccaoRef: undefined,
      }),
    );

    sucessoDe(resultado);
    const carga = primeiroArgumento<Record<string, unknown>>(criarRacMock);
    expect(carga.rncOrigemId).toBe('rnc-origem');
  });
});

describe('abrirRac — auditoria e Nova Ação encadeada (E12)', () => {
  it('a abertura direta monta o carimbo RAC_ABERTO', async () => {
    await autenticarComo(RGQ);

    await abrirRac(entradaAbertura());

    const carga = primeiroArgumento<Record<string, unknown>>(criarRacMock);
    // A trilha do RAC nasce na E12: a action monta o `auditoria` (o `numero` é
    // fundido dentro de `criarRac`). `usuarioId` vem da sessão; `ip`, do cabeçalho.
    expect(carga.auditoria).toMatchObject({
      usuarioId: RGQ.id,
      acao: 'RAC_ABERTO',
      ip: '10.0.0.7',
    });
    // Abertura direta não encadeia.
    expect(carga.novaAcaoDeId).toBeUndefined();
  });

  it('a Nova Ação repassa novaAcaoDeId e escolhe RAC_NOVA_ACAO', async () => {
    // §7.3: ao reprovar, o RGQ abre um RAC novo já vinculado ao anterior. A action
    // escolhe a ação de auditoria pela presença de `novaAcaoDeId`.
    await autenticarComo(RGQ);

    await abrirRac(entradaAbertura({ novaAcaoDeId: 'rac-pai' }));

    const carga = primeiroArgumento<Record<string, unknown>>(criarRacMock);
    expect(carga.novaAcaoDeId).toBe('rac-pai');
    expect(carga.auditoria).toMatchObject({ acao: 'RAC_NOVA_ACAO' });
  });
});

describe('registrarAcaoImediataRac — etapa 1, do responsável, sem assinatura', () => {
  it('é do responsável pelo processo e não pede senha; de outro, lança', async () => {
    // Caso 44.
    // Responsável pelo processo: passa, sem assinatura.
    await autenticarComo(RESPONSAVEL);
    comRac({ status: StatusRac.ABERTO, responsavelProcessoId: RESPONSAVEL.id });

    sucessoDe(await registrarAcaoImediataRac(entradaEtapa1()));
    // Etapa 1 não assina (a assinatura cobre o tratamento e é só na etapa 2).
    expect(verifyMock).not.toHaveBeenCalled();
    expect(registrarAcaoImediataRacDbMock).toHaveBeenCalledTimes(1);

    // Não-responsável (enxerga o RAC por outra razão, mas não é o responsável
    // pelo processo): a guarda de PESSOA lança `ErroAutorizacao`.
    await autenticarComo(OUTRO);
    comRac({ status: StatusRac.ABERTO, responsavelProcessoId: RESPONSAVEL.id });

    await expect(registrarAcaoImediataRac(entradaEtapa1())).rejects.toThrow(ErroAutorizacao);
    expect(registrarAcaoImediataRacDbMock).not.toHaveBeenCalled();
  });
});

describe('concluirTratamentoRac — etapa 2, do responsável, COM assinatura', () => {
  it('exige a assinatura do responsável pelo processo', async () => {
    // Caso 45.
    await autenticarComo(RESPONSAVEL);
    comRac({ status: StatusRac.EM_TRATAMENTO, responsavelProcessoId: RESPONSAVEL.id });

    // O relógio anda dentro da verificação da senha: prova que
    // `assinadoResponsavelProcessoEm` é o carimbo (lido DEPOIS da senha), não uma
    // leitura anterior do relógio.
    const INSTANTE_ASSINATURA = new Date(AGORA.getTime() + 5000);
    verifyMock.mockImplementation(async () => {
      vi.setSystemTime(INSTANTE_ASSINATURA);
      return true;
    });

    sucessoDe(await concluirTratamentoRac(entradaEtapa2()));

    // A senha do envio foi verificada (o mesmo `confirmarAssinatura` do RNC).
    expect(verifyMock).toHaveBeenCalledWith(HASH_ARMAZENADO, SENHA_CORRETA);

    const dados = primeiroArgumento<Record<string, unknown>>(registrarConclusaoTratamentoRacDbMock);
    const assinadoEm = dados.assinadoResponsavelProcessoEm;
    expect(assinadoEm).toBeInstanceOf(Date);
    expect((assinadoEm as Date).getTime()).toBe(INSTANTE_ASSINATURA.getTime());

    // A carga é campo a campo — a senha em claro não escorrega para a camada de
    // dados (e, na E12, não chegaria a um log append-only).
    expect(dados.senha).toBeUndefined();
    expect(JSON.stringify(dados)).not.toContain(SENHA_CORRETA);
  });

  it('estado errado devolve { ok:false }; pessoa errada lança', async () => {
    // Caso 46.
    // Estado errado (RAC ainda ABERTO): resposta de formulário, não de permissão.
    await autenticarComo(RESPONSAVEL);
    comRac({ status: StatusRac.ABERTO, responsavelProcessoId: RESPONSAVEL.id });
    verifyMock.mockResolvedValue(true);

    const resultado = await concluirTratamentoRac(entradaEtapa2());
    // O helper já exige `{ ok: false }` com mensagem não vazia.
    mensagemDeFalha(resultado);
    expect(registrarConclusaoTratamentoRacDbMock).not.toHaveBeenCalled();
    // Recusa por estado não consome tentativa de assinatura.
    expect(verifyMock).not.toHaveBeenCalled();

    // Pessoa errada (não é o responsável pelo processo): LANÇA.
    await autenticarComo(OUTRO);
    comRac({ status: StatusRac.EM_TRATAMENTO, responsavelProcessoId: RESPONSAVEL.id });

    await expect(concluirTratamentoRac(entradaEtapa2())).rejects.toThrow(ErroAutorizacao);
    expect(registrarConclusaoTratamentoRacDbMock).not.toHaveBeenCalled();
  });
});

describe('concluirTratamentoRac — campos 5 e 6 exigidos mesmo com a ação imediata eficaz', () => {
  /** O RAC da correção: contenção que **funcionou** (campo 4 = Sim), em tratamento. */
  function racEficazEmTratamento() {
    return comRac({
      status: StatusRac.EM_TRATAMENTO,
      responsavelProcessoId: RESPONSAVEL.id,
      acaoImediataEficaz: true,
    });
  }

  it('conclui o tratamento de RAC com ação imediata eficaz, gravando causa raiz e corretivas', async () => {
    // Caso 11 — caminho feliz da correção de 05/08/2026. Antes, com o campo 4 em
    // "eficaz", este mesmo cenário gravava `causaRaiz: undefined` e nenhuma
    // corretiva: o RAC encerrava sem eliminar causa nenhuma (contra a ISO 10.2).
    await autenticarComo(RESPONSAVEL);
    racEficazEmTratamento();
    verifyMock.mockResolvedValue(true);

    sucessoDe(await concluirTratamentoRac(entradaEtapa2()));

    const dados = primeiroArgumento<Record<string, unknown>>(registrarConclusaoTratamentoRacDbMock);

    // Campo 5 chega inteiro — nada é descartado pelo caminho.
    expect(dados.causaRaiz).toBe(CAUSA_RAIZ);

    // Campo 6 chega com a linha proposta, campo a campo. O prazo vira `Date` (dia
    // inteiro ancorado pelo core) — não viaja como string.
    const corretivas = dados.acoesCorretivas as Record<string, unknown>[];
    expect(corretivas).toHaveLength(1);
    expect(corretivas[0]).toMatchObject({
      descricao: CORRETIVA.descricao,
      responsavelId: CORRETIVA.responsavelId,
      setorId: CORRETIVA.setorId,
    });
    expect(corretivas[0]?.prazo).toBeInstanceOf(Date);
  });

  it('recusa a conclusão sem causa raiz, mesmo com a ação imediata eficaz', async () => {
    // Caso 12 — o erro que a correção introduz. E ancora a ORDEM: a validação
    // recusa antes de gastar Argon2id na assinatura.
    await autenticarComo(RESPONSAVEL);
    racEficazEmTratamento();
    verifyMock.mockResolvedValue(true);

    const resultado = await concluirTratamentoRac(entradaEtapa2({ causaRaiz: '' }));

    // A mensagem que volta é a do CAMPO recusado — é ela que a tela mostra embaixo
    // da causa raiz, e não um "verifique os campos" genérico.
    const mensagem = mensagemDeFalha(resultado);
    expect(mensagem).toMatch(/causa[ -]?raiz/i);
    // E não pode ser a mensagem ANTIGA ("... — a ação imediata não foi eficaz"),
    // que sob a regra nova estaria errada: a causa raiz é exigida em todo RAC, não
    // por culpa da eficácia.
    expect(mensagem).not.toMatch(/eficaz/i);
    expect(registrarConclusaoTratamentoRacDbMock).not.toHaveBeenCalled();
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('recusa a conclusão sem nenhuma ação corretiva', async () => {
    // Caso 13. Concluir sem propor ação corretiva deixaria o RAC seguir para a
    // verificação sem plano nenhum a verificar.
    await autenticarComo(RESPONSAVEL);
    racEficazEmTratamento();
    verifyMock.mockResolvedValue(true);

    const resultado = await concluirTratamentoRac(entradaEtapa2({ acoesCorretivas: [] }));

    // O helper já exige `{ ok: false }` com mensagem não vazia.
    mensagemDeFalha(resultado);
    expect(registrarConclusaoTratamentoRacDbMock).not.toHaveBeenCalled();
    // Mesma ordem do caso 12: a lista vazia é recusada ANTES da assinatura — sem
    // isto, validar as corretivas depois do Argon2id passaria intacto.
    expect(verifyMock).not.toHaveBeenCalled();
  });
});

/**
 * Taxa de escrita na abertura do RAC (T10.5 · fiação da chave `criacao:`).
 *
 * Mesma fiação de `abrirRnc`: CHECK cedo (aqui DEPOIS de `exigirPapelNaSessao` —
 * só o RGQ abre — e antes do Zod e da consulta ao RNC de origem), INCREMENTO
 * tardio (após `criarRac`, sem `limpar`). O sucesso NÃO zera a chave, e o teto é
 * `MAX_CRIACAO`. Bloqueio volta como `{ ok:false }`, nunca lançado.
 */
describe('abrirRac — taxa de escrita (chave criacao:)', () => {
  it('estoura a chave criacao: e bloqueia antes de ler o RNC de origem e de criar', async () => {
    await autenticarComo(RGQ);

    // O RGQ já passou pela guarda de papel; agora a cota de criação está estourada.
    for (let i = 0; i < MAX_CRIACAO; i += 1) {
      registrarFalha(chaveCriacao(RGQ.id), AGORA);
    }
    // Origem no estado certo, só para provar que o bloqueio corta ANTES de consultá-la.
    rncDb.findFirst.mockResolvedValue({ id: 'rnc-origem', status: StatusRnc.ENCERRADA_INEFICAZ });

    const resultado = await abrirRac(entradaAbertura({ rncOrigemId: 'rnc-origem' }));

    expect(mensagemDeFalha(resultado)).not.toBe('');
    // O corte é cedo: nem `obterRnc` (que lê `prisma.rnc.findFirst`) nem `criarRac`
    // chegam a rodar.
    expect(rncDb.findFirst).not.toHaveBeenCalled();
    expect(criarRacMock).not.toHaveBeenCalled();
  });

  it('o sucesso não zera a chave criacao: — N aberturas passam e a seguinte bloqueia', async () => {
    await autenticarComo(RGQ);

    // Exatamente `MAX_CRIACAO` aberturas diretas (sem RNC de origem) bem-sucedidas:
    // cada uma incrementa a chave, e todas passam até o teto.
    for (let i = 0; i < MAX_CRIACAO; i += 1) {
      sucessoDe(await abrirRac(entradaAbertura()));
    }

    // A (N+1)ª estoura o teto — o sucesso não reiniciou a contagem.
    const bloqueada = await abrirRac(entradaAbertura());
    expect(mensagemDeFalha(bloqueada)).not.toBe('');
    expect(criarRacMock).toHaveBeenCalledTimes(MAX_CRIACAO);
  });
});

describe('espinha das actions do RAC', () => {
  it('sem sessão, lança', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    await expect(abrirRac(entradaAbertura())).rejects.toThrow(ErroNaoAutenticado);
    await expect(registrarAcaoImediataRac(entradaEtapa1())).rejects.toThrow(ErroNaoAutenticado);
    await expect(concluirTratamentoRac(entradaEtapa2())).rejects.toThrow(ErroNaoAutenticado);
  });
});
