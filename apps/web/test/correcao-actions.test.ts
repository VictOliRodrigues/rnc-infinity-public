import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { AcaoAuditoria, ErroAutorizacao, Papel, StatusRnc } from '@rnc/core';
import { corrigirRnc as corrigirNoBanco, prisma } from '@rnc/db';
import { verify } from '@node-rs/argon2';
import { revalidatePath } from 'next/cache';

import { entrar } from '@/app/actions/autenticacao';
import { corrigirRnc } from '@/app/actions/correcao';
import { limparTudo } from '@/lib/rate-limit';
import { ErroNaoAutenticado, NOME_COOKIE_SESSAO } from '@/lib/sessao';

/**
 * Testes TDD da server action de correção pós-assinatura (@rnc/web,
 * app/actions/correcao) — E8 · T8.3.
 *
 * §3 fixa a regra transversal: *"campo assinado não é mais editável. Correção
 * depois da assinatura só pelo RGQ, com justificativa obrigatória e registro no
 * log de auditoria."* §6 põe a linha na matriz: *"Editar após assinatura | RGQ
 * (com justificativa, gera log) | qualquer"* — a única cujo estado exigido é
 * literalmente **qualquer**, encerrados inclusive.
 *
 * Montagem igual à de `encerramento-actions.test.ts`: mock central do Prisma,
 * Argon2 mockado, `next/headers` com armazém de cookies falso e cabeçalhos
 * falsos (o log precisa do IP), `next/cache` mockado, relógio congelado em
 * 21/07/2026 e a sessão aberta pela **própria** `entrar`.
 *
 * Cinco invariantes carregam o arquivo:
 *
 * - **Papel errado LANÇA `ErroAutorizacao`.** Contrato herdado de E6: "você não
 *   pode fazer isso" é falha de permissão. Aqui não há guarda de estado que o
 *   preceda — §6 autoriza em **qualquer** estado —, então a de papel é a
 *   primeira e única.
 * - **Correção NÃO pede senha** (decisão 3 do plano). §4 lista três assinaturas
 *   — abertura, tratativa e verificação. Corrigir é ato administrativo do RGQ,
 *   como o cancelamento (E7): o que o protege é a **justificativa obrigatória**
 *   (§6) mais a confirmação explícita na tela. Não "conserte" a ausência.
 * - **Só campo de seção ASSINADA é corrigível.** Não há o que corrigir onde
 *   ninguém assinou — isso é o fluxo normal, e desviá-lo por aqui pularia a
 *   assinatura de quem deveria dar (§4).
 * - **`solucaoAdequada`, `status` e os carimbos são inalcançáveis.** Trocar a
 *   resposta de "a solução foi adequada?" mudaria o desfecho gravado e seria
 *   reabertura pela porta dos fundos (§3, sem reabertura).
 * - **Correção sem alteração nenhuma é recusada.** Um log com `alteracoes: []`
 *   seria ruído numa tabela append-only, que não tem como ser limpa depois.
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
    // A guarda otimista e a escrita transacional do log têm cobertura própria em
    // `packages/db/test/rnc.test.ts`; aqui o que importa é o que a action manda
    // gravar e quem ela deixa passar.
    corrigirRnc: vi.fn(),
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
const logDb = prisma.logAuditoria as unknown as DelegateMock;

const corrigirNoBancoMock = corrigirNoBanco as unknown as Mock;
const verifyMock = verify as unknown as Mock;
const revalidatePathMock = revalidatePath as unknown as Mock;

const HASH_ARMAZENADO = '$argon2id$v=19$hash-armazenado';
const SENHA_CORRETA = 'senha-correta';

/** Instante congelado: 21/07/2026 12:00 em São Paulo (15:00 UTC). */
const AGORA = new Date('2026-07-21T15:00:00Z');
const ONTEM_ISO = '2026-07-20';
const AMANHA_ISO = '2026-07-22';

const ID_RNC = 'rnc-1';
const ROTA_LISTA = '/rnc';
const ROTA_DETALHE = `/rnc/${ID_RNC}`;

/** Carimbos e valores atuais do documento — o "antes" da correção. */
const ASSINADO = new Date('2026-07-20T15:00:00Z');
const DESCRICAO_ATUAL = 'A peça saiu da linha com a solda torta.';
const DESCRICAO_NOVA = 'A peça saiu da linha com a solda fora da especificação.';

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

/** O único que corrige (§6). */
const RGQ = usuario({
  id: 'u-rgq',
  username: 'cqualidade',
  nome: 'Carla Nunes',
  papel: Papel.RGQ,
  setorId: 's-qualidade',
});

/** A pessoa que tratou — enxerga o documento e assinou a seção 2. */
const RESPONSAVEL = usuario({
  id: 'u-maria',
  username: 'msouza',
  nome: 'Maria Souza',
});

/** Líder de setor — §6: "só ganha visibilidade". */
const LIDER = usuario({
  id: 'u-lider',
  username: 'mlima',
  nome: 'Marta Lima',
  papel: Papel.LIDER_SETOR,
});

const usuarios = new Map<string, Usuario>();

/** A RNC como `obterRnc` a devolve — o documento inteiro em leitura (§5.8). */
type RncNoBanco = Record<string, unknown>;

/** RNC encerrada como eficaz: as três seções assinadas, sem RAC. */
function rncEncerrada(dados: RncNoBanco = {}): RncNoBanco {
  return {
    id: ID_RNC,
    numero: '0007/2026',
    status: StatusRnc.ENCERRADA_EFICAZ,
    responsavelId: RESPONSAVEL.id,

    dataOcorrido: new Date('2026-07-15T12:00:00.000Z'),
    tipos: ['PRODUTO_SERVICO'],
    terceiroEnvolvido: null,
    descricao: DESCRICAO_ATUAL,
    assinadoEmitenteEm: ASSINADO,

    disposicoes: ['CORRECAO'],
    disposicaoOutro: null,
    descricaoDisposicao: 'Peça retrabalhada.',
    dataResolucao: new Date('2026-07-18T12:00:00.000Z'),
    assinadoResponsavelEm: ASSINADO,

    dataReinspecao: new Date('2026-07-19T12:00:00.000Z'),
    solucaoAdequada: true,
    numeroRacLegado: null,
    observacoes: 'Sem reincidência.',
    assinadoRgqEm: ASSINADO,

    ...dados,
  };
}

/** RNC aberta: só a seção 1 assinada. */
function rncAberta(dados: RncNoBanco = {}): RncNoBanco {
  return rncEncerrada({
    status: StatusRnc.ABERTA,
    responsavelId: null,
    disposicoes: [],
    disposicaoOutro: null,
    descricaoDisposicao: null,
    dataResolucao: null,
    assinadoResponsavelEm: null,
    dataReinspecao: null,
    solucaoAdequada: null,
    numeroRacLegado: null,
    observacoes: null,
    assinadoRgqEm: null,
    ...dados,
  });
}

/** Põe a RNC no banco falso — sempre DEPOIS de `autenticarComo`. */
function comRnc(rnc: RncNoBanco): RncNoBanco {
  rncDb.findFirst.mockResolvedValue(rnc);
  return rnc;
}

/** Entrada válida da correção; cada caso altera só o que está testando. */
function entradaCorrecao(extra: Record<string, unknown> = {}) {
  return {
    rncId: ID_RNC,
    justificativa: 'Erro de digitação apontado pelo emitente.',
    descricao: DESCRICAO_NOVA,
    ...extra,
  };
}

/**
 * Entrada com chaves que o contrato **não** declara — como um cliente forjado a
 * enviaria. O cast duplo é deliberado: em produção o tipo já barra isso no
 * TypeScript, e o que os casos abaixo provam é que o `strip` do `z.object`
 * também barra em **runtime**, que é o único lugar onde uma chamada direta à
 * server action chega.
 */
function entradaForjada(extra: Record<string, unknown>) {
  return { ...entradaCorrecao(), ...extra } as unknown as Parameters<
    typeof corrigirRnc
  >[0];
}

function semear(): void {
  usuarios.clear();
  for (const pessoa of [RGQ, RESPONSAVEL, LIDER]) {
    usuarios.set(pessoa.id, pessoa);
  }
}

/**
 * Liga o banco falso. `findUnique` e `findFirst` de usuário recebem a MESMA
 * implementação, despachando pelo formato do `where` (regra do reference doc).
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
  corrigirNoBancoMock.mockResolvedValue(true);
}

/** Primeiro argumento da primeira chamada de um mock, com guarda explícita. */
function primeiroArgumento<T>(mock: Mock): T {
  const chamada = mock.mock.calls[0];
  if (!chamada) {
    throw new Error(
      `esperava ao menos uma chamada ao mock, houve ${mock.mock.calls.length}`,
    );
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

describe('corrigirRnc — o caminho do RGQ', () => {
  it('RGQ corrige a descrição de RNC encerrada', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    const resultado = await corrigirRnc(entradaCorrecao());

    sucessoDe(resultado);

    const dados = primeiroArgumento<Record<string, unknown>>(corrigirNoBancoMock);

    // É o caso que §6 existe para permitir: estado exigido **qualquer**. Sem
    // ele, um erro de digitação numa RNC encerrada seria eterno — não há
    // reabertura (§3) nem nenhum outro caminho de escrita.
    expect(dados.rncId).toBe(ID_RNC);
    expect(dados.statusEsperado).toBe(StatusRnc.ENCERRADA_EFICAZ);

    // **Só o campo mudado.** Reenviar o documento inteiro poria onze campos no
    // `data` do `updateMany` e onze linhas de "alteração" no log, sendo que dez
    // não mudaram.
    expect(dados.campos).toEqual({ descricao: DESCRICAO_NOVA });

    // Nenhum `status` na carga: corrigir não é transição.
    expect(Object.keys(dados.campos as object)).not.toContain('status');
  });

  it('registra RNC_CORRIGIDA com a justificativa e o antes/depois', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    await corrigirRnc(entradaCorrecao());

    const dados = primeiroArgumento<Record<string, unknown>>(corrigirNoBancoMock);
    const auditoria = dados.auditoria as Record<string, unknown>;
    const detalhe = auditoria.detalhe as Record<string, unknown>;

    expect(auditoria.acao).toBe(AcaoAuditoria.RNC_CORRIGIDA);
    // Quem corrigiu vem da SESSÃO, nunca do cliente — aceitá-lo de fora deixaria
    // o log nascer mentindo.
    expect(auditoria.usuarioId).toBe(RGQ.id);
    expect(auditoria.ip).toBe('10.0.0.7');

    // §6 exige a justificativa, e é no log que ela mora: ao contrário do
    // cancelamento (E7), a correção não muda o estado do documento — não há nada
    // no detalhe que precise dela para se explicar.
    expect(detalhe.justificativa).toBe('Erro de digitação apontado pelo emitente.');
    expect(detalhe.alteracoes).toEqual([
      { campo: 'descricao', antes: DESCRICAO_ATUAL, depois: DESCRICAO_NOVA },
    ]);
  });

  it('revalida a lista e o detalhe no sucesso', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    await corrigirRnc(entradaCorrecao());

    // Sem revalidar, o RGQ volta para uma página em cache que ainda mostra o
    // texto errado — e a marca de "corrigido" (que sai do log) não aparece.
    expect(revalidatePathMock).toHaveBeenCalledWith(ROTA_LISTA);
    expect(revalidatePathMock).toHaveBeenCalledWith(ROTA_DETALHE);
  });

  it('corrigir não verifica senha', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());
    verifyMock.mockResolvedValue(true);

    sucessoDe(await corrigirRnc(entradaCorrecao()));

    // Decisão 3 do plano: §4 lista TRÊS assinaturas — abertura, tratativa e
    // verificação. Corrigir é ato administrativo do RGQ, como o cancelamento
    // (E7): o que o protege é a justificativa obrigatória mais a confirmação da
    // tela. Uma senha exigida aqui consumiria tentativa do rate limit de
    // assinatura sem ser assinatura.
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('corrige também RNC em aberto', async () => {
    await autenticarComo(RGQ);
    comRnc(rncAberta());

    // §6 diz "qualquer": o encerrado é o caso que só a correção alcança, mas o
    // documento em aberto também tem seção 1 assinada — e campo assinado não é
    // editável pelo fluxo normal (§3).
    sucessoDe(await corrigirRnc(entradaCorrecao()));

    const dados = primeiroArgumento<Record<string, unknown>>(corrigirNoBancoMock);
    expect(dados.statusEsperado).toBe(StatusRnc.ABERTA);
  });
});

describe('corrigirRnc — quem não corrige', () => {
  it('comum que tenta corrigir recebe ErroAutorizacao', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc(rncEncerrada({ responsavelId: null }));

    // Ancorado por TIPO: um `rejects.toThrow()` solto seria satisfeito por um
    // `ZodError` e deixaria de provar a ordem da espinha.
    await expect(corrigirRnc(entradaCorrecao())).rejects.toThrow(ErroAutorizacao);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });

  it('líder de setor que tenta corrigir recebe ErroAutorizacao', async () => {
    await autenticarComo(LIDER);
    comRnc(rncEncerrada());

    // §6: o líder "só ganha visibilidade". Ele ENXERGA a RNC do setor — e é
    // justamente por enxergar que precisa ser barrado aqui.
    await expect(corrigirRnc(entradaCorrecao())).rejects.toThrow(ErroAutorizacao);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });

  it('responsável designado que tenta corrigir recebe ErroAutorizacao', async () => {
    await autenticarComo(RESPONSAVEL);
    comRnc(rncEncerrada({ status: StatusRnc.EM_TRATATIVA, responsavelId: RESPONSAVEL.id }));

    // Pessoa certa para TRATAR, papel errado para CORRIGIR. Corrigir a própria
    // seção depois de assiná-la seria burlar §3 sem passar pelo RGQ.
    await expect(corrigirRnc(entradaCorrecao())).rejects.toThrow(ErroAutorizacao);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });

  it('sem sessão, lança', async () => {
    expect(armazemCookies.get(NOME_COOKIE_SESSAO)).toBeUndefined();

    // Primeiro passo da espinha obrigatória. Para sessão morta a resposta certa
    // é a navegação seguinte levar ao login, não uma mensagem de formulário.
    await expect(corrigirRnc(entradaCorrecao())).rejects.toThrow(ErroNaoAutenticado);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });

  it('RNC invisível responde "não encontrada", sem revelar existência', async () => {
    await autenticarComo(RGQ);
    // `obterRnc` devolve `null` para "não existe" e para "não é visível", sem
    // distinguir os dois — a mesma política do detalhe (§5.2).
    rncDb.findFirst.mockResolvedValue(null);

    const resultado = await corrigirRnc(entradaCorrecao());

    expect(mensagemDeFalha(resultado)).toMatch(/encontrada|visibilidade/i);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });
});

describe('corrigirRnc — o que a correção não alcança', () => {
  it('justificativa vazia é recusada antes de qualquer escrita', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    const resultado = await corrigirRnc(entradaCorrecao({ justificativa: '   ' }));

    // Espaço em branco satisfaria um `min(1)` cru. §6 exige justificativa — e é
    // ela, e não uma senha, que protege a alteração de um documento assinado.
    expect(mensagemDeFalha(resultado)).toMatch(/justificativa/i);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
    // Validação vem antes de tocar o banco: nem a RNC foi lida.
    expect(rncDb.findFirst).not.toHaveBeenCalled();
  });

  it('correção sem nenhuma mudança é recusada sem gravar log', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    // O valor enviado é exatamente o que já está gravado.
    const resultado = await corrigirRnc(entradaCorrecao({ descricao: DESCRICAO_ATUAL }));

    // Log com `alteracoes: []` seria uma linha dizendo que algo aconteceu sem
    // dizer o quê — e a tabela é append-only, não dá para limpar depois.
    expect(mensagemDeFalha(resultado)).toMatch(/altera|mudan|nenhum/i);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
    expect(logDb.create).not.toHaveBeenCalled();
  });

  it('campo de seção não assinada é recusado', async () => {
    await autenticarComo(RGQ);
    comRnc(rncAberta());

    const resultado = await corrigirRnc({
      rncId: ID_RNC,
      justificativa: 'Ajuste da disposição.',
      descricaoDisposicao: 'texto que ninguém assinou',
    });

    // Não há o que **corrigir** onde ninguém assinou: a seção 2 em branco de uma
    // RNC `ABERTA` é o fluxo normal, e quem a preenche é o responsável
    // designado, com a assinatura dele (§4). Corrigi-la por aqui gravaria a
    // seção 2 sem carimbo nenhum.
    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });

  it('nº da RAC é recusado quando a solução foi adequada', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada({ solucaoAdequada: true }));

    const resultado = await corrigirRnc({
      rncId: ID_RNC,
      justificativa: 'Número da RAC informado pelo RGQ.',
      numeroRacLegado: 'RAC 013/2026',
    });

    // §5.7: a RAC só existe no "Não". Gravá-la numa RNC encerrada como **eficaz**
    // poria em destaque, no detalhe e no FOR 004 impresso, a referência de uma
    // RAC que ninguém abriu.
    expect(mensagemDeFalha(resultado)).not.toBe('');
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });

  it('tentativa de corrigir o status é descartada pelo schema', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    sucessoDe(await corrigirRnc(entradaForjada({ status: StatusRnc.ABERTA })));

    const dados = primeiroArgumento<Record<string, unknown>>(corrigirNoBancoMock);

    // O `strip` do `z.object` é o que impede a versão forjada de chegar ao
    // `data` do Prisma. Reabrir o `status` por aqui seria reabertura pela porta
    // dos fundos (§3, sem reabertura).
    expect(Object.keys(dados.campos as object)).toEqual(['descricao']);
    expect(JSON.stringify(dados.campos)).not.toContain(StatusRnc.ABERTA);
  });

  it('tentativa de corrigir carimbo de assinatura é descartada', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    sucessoDe(
      await corrigirRnc(
        entradaForjada({
          assinadoRgqEm: '2026-07-21T12:00:00.000Z',
          assinadoEmitenteEm: '2026-07-21T12:00:00.000Z',
          solucaoAdequada: false,
        }),
      ),
    );

    const campos = primeiroArgumento<Record<string, unknown>>(corrigirNoBancoMock)
      .campos as Record<string, unknown>;

    // O carimbo é o **fato** de alguém ter assinado; reescrevê-lo é falsificar
    // assinatura eletrônica (§4). E `solucaoAdequada` mudaria o desfecho
    // gravado — correção conserta registro, não decisão (decisão 4 do plano).
    expect(campos.assinadoRgqEm).toBeUndefined();
    expect(campos.assinadoEmitenteEm).toBeUndefined();
    expect(campos.solucaoAdequada).toBeUndefined();
    expect(Object.keys(campos)).toEqual(['descricao']);
  });

  it('recusa data do ocorrido futura, como na abertura', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    const resultado = await corrigirRnc({
      rncId: ID_RNC,
      justificativa: 'Data lançada errada.',
      dataOcorrido: AMANHA_ISO,
    });

    // §5.4 vale igual na correção: corrigir não pode ser a porta por onde entra
    // o que a abertura recusa. O "hoje" é o do SERVIDOR.
    expect(mensagemDeFalha(resultado)).toMatch(/data|futura/i);
    expect(corrigirNoBancoMock).not.toHaveBeenCalled();
  });

  it('estado mudou entre ler e gravar vira mensagem', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());
    // `count === 0` na guarda otimista: a RNC saiu do estado lido entre a
    // leitura e a escrita.
    corrigirNoBancoMock.mockResolvedValue(false);

    const resultado = await corrigirRnc(entradaCorrecao());

    // `false` da camada de dados NUNCA pode virar sucesso silencioso: o RGQ
    // fecharia a tela achando que corrigiu.
    expect(mensagemDeFalha(resultado)).toMatch(/mudou|situação|recarregue/i);
  });

  it('aceita corrigir data do ocorrido para um dia passado', async () => {
    await autenticarComo(RGQ);
    comRnc(rncEncerrada());

    // Par obrigatório do caso da data futura: uma action que recusasse toda data
    // passaria lá e travaria a correção legítima.
    sucessoDe(
      await corrigirRnc({
        rncId: ID_RNC,
        justificativa: 'Data lançada errada.',
        dataOcorrido: ONTEM_ISO,
      }),
    );

    const campos = primeiroArgumento<Record<string, unknown>>(corrigirNoBancoMock)
      .campos as Record<string, unknown>;

    // A data desce como `Date` já ancorada ao meio-dia UTC pelo core: uma string
    // ISO crua no `data` do Prisma viraria meia-noite **UTC**, ou seja, o dia
    // anterior em São Paulo.
    expect(campos.dataOcorrido).toBeInstanceOf(Date);
  });
});
