import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { MAX_TENTATIVAS, Papel, StatusRnc, TipoNaoConformidade } from '@rnc/core';
import { registrarAuditoria } from '@rnc/db/auditoria';
import { renderToBuffer } from '@react-pdf/renderer';

import { GET } from '@/app/(app)/rnc/[id]/pdf/route';
import type { RncDetalhe } from '@/lib/consulta-rnc';
import { obterRnc } from '@/lib/consulta-rnc';
import {
  adquirirVagaRender,
  limparRenders,
  MAX_RENDERS_SIMULTANEOS,
} from '@/lib/limite-render';
import { chavePdf, limparTudo, registrarFalha } from '@/lib/rate-limit';
import { lerSessao } from '@/lib/sessao';

/**
 * Testes TDD do endpoint de exportação do FOR 004 (@rnc/web,
 * app/(app)/rnc/[id]/pdf/route) — E9 · T9.2.
 *
 * §6 dá a ação a *"quem enxerga o RNC"*, em *"qualquer"* estado — **sem guarda
 * de papel e sem guarda de estado**. Quem separa é a **visibilidade** (§5.2), e
 * ela entra pelo mesmo mecanismo de todo o resto: `obterRnc(sessao, id)`, com
 * `whereVisibilidade` no `where`. `null` vira **404**, nunca `/acesso-negado`.
 *
 * Estes casos medem a **espinha**, não a tipografia: `renderToBuffer` é mockado
 * e devolve um buffer fixo. O que o documento diz tem cobertura própria em
 * `for004.test.ts`, que é puro.
 *
 * Quatro invariantes carregam o arquivo:
 *
 * - **Route Handler NÃO executa layout.** A guarda de sessão e de senha
 *   temporária de `(app)/layout.tsx` não vale aqui, mesmo a rota morando debaixo
 *   do grupo `(app)`. Sem `lerSessao()` no próprio handler, um cookie assinado
 *   de usuário **inativo** — que o middleware aprova, porque ele só confere
 *   assinatura — baixaria o documento.
 * - **RNC fora da visibilidade não chega a ser renderizada.** 404 com o PDF já
 *   gerado ainda teria custado a leitura do documento alheio.
 * - **RNC parcialmente preenchida também exporta** (T9.2, terceiro subtask):
 *   nenhuma guarda de "só exporta se completa" pode nascer.
 * - **Exportar não audita.** §9 lista ações de **escrita**; exportar é leitura —
 *   a mesma decisão de E5. Exportar não fez o enum crescer: `AcaoAuditoria` tem
 *   25 membros (18 RNC + 7 RAC), nenhum de exportação. O caso 7 é guarda de
 *   regressão para que uma revisão futura não "conserte" a ausência.
 *
 * **Papel não entra em nenhum caso, de propósito.** Um teste de "COMUM recebe
 * 403" estaria cobrando uma regra que o escopo não tem.
 */

const { PDF_FALSO } = vi.hoisted(() => ({
  // Bytes reconhecíveis: é o que prova que o corpo da resposta é o buffer
  // renderizado, e não uma string qualquer montada pelo handler.
  PDF_FALSO: Buffer.from('%PDF-1.7 conteudo-de-teste'),
}));

vi.mock('@react-pdf/renderer', () => ({
  renderToBuffer: vi.fn(async () => PDF_FALSO),
  // `documento.tsx` chama `StyleSheet.create` no topo do módulo e usa os
  // primitivos como componentes — aqui eles só precisam existir.
  StyleSheet: { create: (estilos: unknown) => estilos },
  Document: 'Document',
  Page: 'Page',
  View: 'View',
  Text: 'Text',
}));

vi.mock('@/lib/sessao', () => ({
  lerSessao: vi.fn(),
}));

vi.mock('@/lib/consulta-rnc', () => ({
  // A ÚNICA leitura de RNC permitida (E5). O handler não abre consulta própria
  // ao delegate de RNC do Prisma: se abrisse, este mock não seria suficiente e
  // o caso de 404 passaria a depender do banco.
  obterRnc: vi.fn(),
}));

vi.mock('@rnc/db/auditoria', () => ({
  registrarAuditoria: vi.fn(),
}));

const lerSessaoMock = lerSessao as unknown as Mock;
const obterRncMock = obterRnc as unknown as Mock;
const renderToBufferMock = renderToBuffer as unknown as Mock;
const registrarAuditoriaMock = registrarAuditoria as unknown as Mock;

const SESSAO_COMUM = {
  id: 'usuario-1',
  username: 'jsilva',
  nome: 'João da Silva',
  papel: Papel.COMUM,
  setorId: 'setor-1',
  precisaTrocarSenha: false,
};

const ID_RNC = 'rnc-1';

/** RNC sintética; o conteúdo não importa aqui — quem o cobre é `for004.test.ts`. */
function rnc(dados: Partial<RncDetalhe> = {}): RncDetalhe {
  return {
    id: ID_RNC,
    numero: '0001/2026',
    ano: 2026,
    sequencial: 1,
    status: StatusRnc.ENCERRADA_EFICAZ,

    dataAbertura: new Date('2026-07-01T12:00:00Z'),
    dataOcorrido: new Date('2026-06-28T12:00:00Z'),
    tipos: [TipoNaoConformidade.PRODUTO_SERVICO],
    terceiroEnvolvido: null,
    descricao: 'Peça recebida fora da especificação dimensional.',
    assinadoEmitenteEm: new Date('2026-07-01T12:05:00Z'),
    emitente: { nome: 'João da Silva', username: 'jsilva' },
    emitenteSetor: { nome: 'Produção' },

    designadoEm: new Date('2026-07-02T12:00:00Z'),
    disposicoes: [],
    disposicaoOutro: null,
    descricaoDisposicao: 'Peça retrabalhada.',
    dataResolucao: new Date('2026-07-10T12:00:00Z'),
    assinadoResponsavelEm: new Date('2026-07-10T13:00:00Z'),
    responsavelId: 'usuario-2',
    responsavel: { nome: 'Maria Souza', username: 'msouza' },
    responsavelSetor: { nome: 'Manutenção' },
    designadoPor: { nome: 'Ana Lima', username: 'alima' },

    dataReinspecao: new Date('2026-07-18T12:00:00Z'),
    solucaoAdequada: true,
    numeroRacLegado: null,
    observacoes: null,
    assinadoRgqEm: new Date('2026-07-18T13:00:00Z'),
    rgq: { nome: 'Ana Lima', username: 'alima' },

    canceladoEm: null,
    justificativaCancelamento: null,
    canceladoPor: null,

    ...dados,
  };
}

/** Chama o handler como o Next o chama: `params` é uma Promise (Next 15). */
function exportar(id: string = ID_RNC): Promise<Response> {
  return GET(new Request(`http://rnc.local/rnc/${id}/pdf`), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  renderToBufferMock.mockResolvedValue(PDF_FALSO);
  // Estado de MÓDULO compartilhado (Fase C): o semáforo e o `Map` do throttle
  // são módulos REAIS — não mockados —, e sobrevivem entre casos. Sem reset, uma
  // vaga ocupada (503) ou uma chave estourada (429) contaminaria os próximos.
  limparRenders();
  limparTudo();
});

describe('GET /rnc/[id]/pdf', () => {
  it('RNC visível responde 200 com Content-Type de PDF', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc());

    const resposta = await exportar();

    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-type')).toBe('application/pdf');

    // O corpo é o buffer renderizado — não uma mensagem de texto com o
    // cabeçalho certo, que passaria em qualquer asserção só de status.
    const corpo = Buffer.from(await resposta.arrayBuffer());
    expect(corpo.equals(PDF_FALSO)).toBe(true);
    expect(renderToBufferMock).toHaveBeenCalledTimes(1);
  });

  it('o nome do arquivo baixado carrega o número da RNC', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc({ numero: '0001/2026' }));

    const resposta = await exportar();
    const disposicao = resposta.headers.get('content-disposition') ?? '';

    // §5.8 chama a ação de "exportar": `attachment` baixa o arquivo;
    // `inline` abriria o visualizador e a pessoa acharia que não baixou.
    expect(disposicao).toContain('attachment');
    expect(disposicao).toContain('RNC-0001-2026.pdf');

    // A barra do número (§7) não pode vazar para o cabeçalho.
    expect(disposicao).not.toContain('0001/2026');

    // Documento de acesso restrito por pessoa: um proxy da rede local (T10.2)
    // não pode guardar o PDF de uma RNC para entregar a outra sessão.
    expect(resposta.headers.get('cache-control')).toContain('no-store');
  });

  it('a consulta passa pela regra de visibilidade', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc());

    await exportar(ID_RNC);

    // Ancora o ARGUMENTO, não a contagem: `obterRnc` aplica
    // `whereVisibilidade(sessao)` no `where`, então passar a sessão é o que
    // liga a exportação à regra de §5.2. Uma chamada só com o id compilaria e
    // devolveria RNC alheia.
    expect(obterRncMock).toHaveBeenCalledWith(SESSAO_COMUM, ID_RNC);
  });

  it('RNC fora da visibilidade responde 404 e não gera PDF', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    // `null` cobre os dois casos — não existe e não é visível — e os dois viram
    // a mesma resposta: `/acesso-negado` confirmaria que a RNC existe.
    obterRncMock.mockResolvedValue(null);

    const resposta = await exportar('rnc-de-outra-pessoa');

    expect(resposta.status).toBe(404);

    // O segundo expect é o que importa: 404 com o PDF já renderizado ainda
    // teria custado a leitura e o processamento do documento alheio.
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('sem sessão responde 401 e não consulta a RNC', async () => {
    lerSessaoMock.mockResolvedValue(null);

    const resposta = await exportar();

    // Endpoint de arquivo responde 401, não redirect. Este ramo cobre o cookie
    // assinado de usuário **inativo**: o middleware o aprova (só confere
    // assinatura) e o layout, que faria a guarda, NÃO roda em route handler.
    expect(resposta.status).toBe(401);
    expect(obterRncMock).not.toHaveBeenCalled();
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('RNC parcialmente preenchida também é exportada', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(
      rnc({
        status: StatusRnc.ABERTA,
        designadoEm: null,
        descricaoDisposicao: null,
        dataResolucao: null,
        assinadoResponsavelEm: null,
        responsavelId: null,
        responsavel: null,
        responsavelSetor: null,
        designadoPor: null,
        dataReinspecao: null,
        solucaoAdequada: null,
        assinadoRgqEm: null,
        rgq: null,
      }),
    );

    const resposta = await exportar();

    // T9.2, terceiro subtask. Uma guarda de "só exporta se completa" tiraria o
    // PDF exatamente de quem mais precisa dele: a RNC em andamento.
    expect(resposta.status).toBe(200);
    expect(renderToBufferMock).toHaveBeenCalledTimes(1);
  });

  it('exportar não escreve no log de auditoria', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc());

    const resposta = await exportar();

    // A exportação precisa ter ACONTECIDO para que a ausência do log signifique
    // alguma coisa — senão o caso passaria por não ter feito nada.
    expect(resposta.status).toBe(200);

    // §9 lista as ações auditáveis, todas de **escrita**; exportar é leitura, e
    // esta foi a mesma decisão de E5. Auditar cada exportação faria a trilha de
    // uma RNC muito consultada crescer sem limite numa tabela append-only que
    // não pode ser limpa. Guarda de regressão: não "conserte" a ausência.
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
  });

  // --- Endurecimento contra DoS (Fase C) ---------------------------------
  // O semáforo (`@/lib/limite-render`) e o throttle (`@/lib/rate-limit`) são
  // exercidos pelos MÓDULOS REAIS: os casos abaixo pré-ocupam vaga / pré-estouram
  // a chave direto neles e observam a espinha do handler reagir.

  it('com o semáforo de render cheio responde 503 e não renderiza', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc());

    // Ocupa TODAS as vagas antes do GET, pelo módulo real do semáforo. O handler
    // ainda autentica e lê a RNC visível, mas não acha vaga para renderizar.
    for (let i = 0; i < MAX_RENDERS_SIMULTANEOS; i += 1) {
      expect(adquirirVagaRender()).toBe(true);
    }

    const resposta = await exportar();

    // 503 "tente de novo já", em vez de aceitar a carga e derrubar o processo
    // único do contêiner.
    expect(resposta.status).toBe(503);
    // O que carrega o caso: com o teto cheio, o render caro nem começa.
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('com a chave pdf estourada responde 429 e não consulta nem renderiza', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc());

    // Pré-estoura o teto do usuário na chave `pdf:<id>`, pelo módulo real: bastam
    // MAX_TENTATIVAS contagens para bloquear.
    for (let i = 0; i < MAX_TENTATIVAS; i += 1) {
      registrarFalha(chavePdf(SESSAO_COMUM.id));
    }

    const resposta = await exportar();

    // O throttle vem ANTES da leitura: bloqueado, o handler nem consulta a RNC
    // (poupando o banco) nem entra no render caro.
    expect(resposta.status).toBe(429);
    expect(obterRncMock).not.toHaveBeenCalled();
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('a exportação bem-sucedida é contabilizada no throttle de PDF', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc());

    // Ao contrário do login (que ZERA a chave ao acertar a senha), cada download
    // conta: MAX_TENTATIVAS exportações bem-sucedidas esgotam a cota do usuário.
    for (let i = 0; i < MAX_TENTATIVAS; i += 1) {
      const resposta = await exportar();
      expect(resposta.status).toBe(200);
      await resposta.arrayBuffer();
    }

    // A próxima já nasce bloqueada — prova de que o sucesso NÃO limpou a chave.
    obterRncMock.mockClear();
    renderToBufferMock.mockClear();
    const bloqueada = await exportar();

    expect(bloqueada.status).toBe(429);
    expect(obterRncMock).not.toHaveBeenCalled();
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('a vaga do semáforo é liberada após um 200', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRncMock.mockResolvedValue(rnc());

    // Cada exportação ocupa uma vaga durante o render e a devolve no `finally`.
    // Se a vaga vazasse, exportações sequenciais esgotariam o semáforo e a
    // (MAX+1)-ésima cairia em 503 — aqui todas as MAX+1 passam com 200.
    for (let i = 0; i < MAX_RENDERS_SIMULTANEOS + 1; i += 1) {
      const resposta = await exportar();
      expect(resposta.status).toBe(200);
      await resposta.arrayBuffer();
    }

    // Prova direta de que nada vazou: todas as vagas voltaram a estar livres.
    for (let i = 0; i < MAX_RENDERS_SIMULTANEOS; i += 1) {
      expect(adquirirVagaRender()).toBe(true);
    }
  });
});
