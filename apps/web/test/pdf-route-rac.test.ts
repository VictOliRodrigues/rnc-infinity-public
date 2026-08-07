import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { FormaDeteccao, MAX_TENTATIVAS, Papel, StatusRac } from '@rnc/core';
import { renderToBuffer } from '@react-pdf/renderer';

import { GET } from '@/app/(app)/rac/[id]/pdf/route';
import type { RacDetalhe } from '@/lib/consulta-rac';
import { obterRac } from '@/lib/consulta-rac';
import {
  adquirirVagaRender,
  limparRenders,
  MAX_RENDERS_SIMULTANEOS,
} from '@/lib/limite-render';
import { chavePdf, limparTudo, registrarFalha } from '@/lib/rate-limit';
import { lerSessao } from '@/lib/sessao';

/**
 * Testes TDD do endpoint de exportação do FOR 005 (@rnc/web,
 * app/(app)/rac/[id]/pdf/route) — E12 (T12.4).
 *
 * Espelha o handler do FOR 004 (E9). §7.5 dá a exportação a quem enxerga o RAC,
 * respeitando a visibilidade — **sem guarda de papel, sem guarda de estado**.
 * Quem separa é `obterRac(sessao, id)`, com `whereVisibilidadeRac` no `where`:
 * `null` vira **404**, nunca `/acesso-negado`.
 *
 * Route Handler NÃO executa layout: a autenticação é refeita com `lerSessao()` no
 * próprio handler (sem sessão → 401). `renderToBuffer` é mockado; o que o
 * documento diz tem cobertura em `for005.test.ts`.
 */

const { PDF_FALSO } = vi.hoisted(() => ({
  PDF_FALSO: Buffer.from('%PDF-1.7 conteudo-de-teste-rac'),
}));

vi.mock('@react-pdf/renderer', () => ({
  renderToBuffer: vi.fn(async () => PDF_FALSO),
  StyleSheet: { create: (estilos: unknown) => estilos },
  Document: 'Document',
  Page: 'Page',
  View: 'View',
  Text: 'Text',
}));

vi.mock('@/lib/sessao', () => ({
  lerSessao: vi.fn(),
}));

vi.mock('@/lib/consulta-rac', () => ({
  obterRac: vi.fn(),
}));

const lerSessaoMock = lerSessao as unknown as Mock;
const obterRacMock = obterRac as unknown as Mock;
const renderToBufferMock = renderToBuffer as unknown as Mock;

const SESSAO_COMUM = {
  id: 'usuario-1',
  username: 'jsilva',
  nome: 'João da Silva',
  papel: Papel.COMUM,
  setorId: 'setor-1',
  precisaTrocarSenha: false,
};

const ID_RAC = 'rac-1';

/** RAC sintético; o conteúdo não importa aqui — quem o cobre é `for005.test.ts`. */
function rac(dados: Partial<RacDetalhe> = {}): RacDetalhe {
  return {
    id: ID_RAC,
    numero: 'RAC 0001/2026',
    ano: 2026,
    sequencial: 1,
    status: StatusRac.ABERTO,

    dataDeteccao: new Date('2026-07-01T12:00:00Z'),
    dataAbertura: new Date('2026-07-01T13:00:00Z'),
    responsavelProcessoId: 'u-resp',
    formaDeteccao: FormaDeteccao.AUDITORIA_INTERNA,
    formaDeteccaoRef: 'AI-2026-03',
    descricaoNc: 'Não conformidade reincidente.',
    abrangencia: 'Linha 2.',
    responsavelProcesso: { nome: 'João Silva', username: 'jsilva' },
    responsavelProcessoSetor: { nome: 'Produção' },

    acaoImediataEficaz: null,
    analiseData: null,
    analiseObs: null,
    assinadoResponsavelProcessoEm: null,
    analiseResponsavel: null,

    causaRaiz: null,
    atualizarRiscos: null,
    podeOutrosProcessos: null,
    podeOutrosProcessosDesc: null,
    necessitaMudancaSg: null,

    rgqId: null,
    implementado: null,
    eficaz: null,
    verificacaoObs: null,
    assinadoRgqEm: null,
    rgq: null,

    canceladoEm: null,
    justificativaCancelamento: null,
    canceladoPor: null,

    rncOrigemId: null,
    rncOrigem: null,
    novaAcaoDeId: null,
    novaAcaoDe: null,
    novasAcoes: [],

    acoes: [],

    ...dados,
  } as RacDetalhe;
}

function exportar(id: string = ID_RAC): Promise<Response> {
  return GET(new Request(`http://rnc.local/rac/${id}/pdf`), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  renderToBufferMock.mockResolvedValue(PDF_FALSO);
  // Estado de MÓDULO compartilhado (Fase C): semáforo e `Map` do throttle são
  // módulos REAIS e sobrevivem entre casos. Sem reset, uma vaga ocupada (503) ou
  // uma chave estourada (429) contaminaria os próximos.
  limparRenders();
  limparTudo();
});

describe('GET /rac/[id]/pdf', () => {
  it('RAC visível responde 200 com Content-Type de PDF', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(rac());

    const resposta = await exportar();

    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-type')).toBe('application/pdf');

    const corpo = Buffer.from(await resposta.arrayBuffer());
    expect(corpo.equals(PDF_FALSO)).toBe(true);
    expect(renderToBufferMock).toHaveBeenCalledTimes(1);
  });

  it('o nome do arquivo baixado carrega o número do RAC, saneado', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(rac({ numero: 'RAC 0001/2026' }));

    const resposta = await exportar();
    const disposicao = resposta.headers.get('content-disposition') ?? '';

    expect(disposicao).toContain('attachment');
    // Âncora POSITIVA da forma saneada (espelha o teste do RNC): `nomeArquivoFor005`
    // troca espaço/barra por hífen e prefixa `RAC-`. Sem esta âncora, um nome errado
    // (número perdido ou mutilado) ainda passaria só na negação da forma crua abaixo.
    expect(disposicao).toContain('RAC-RAC-0001-2026.pdf');
    // A barra e o espaço do número não podem vazar para o cabeçalho.
    expect(disposicao).not.toContain('RAC 0001/2026');
    expect(resposta.headers.get('cache-control')).toContain('no-store');
  });

  it('a consulta passa pela regra de visibilidade do RAC', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(rac());

    await exportar(ID_RAC);

    // Ancora o ARGUMENTO: `obterRac` aplica `whereVisibilidadeRac(sessao)`.
    expect(obterRacMock).toHaveBeenCalledWith(SESSAO_COMUM, ID_RAC);
  });

  it('RAC fora da visibilidade responde 404 e não gera PDF', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(null);

    const resposta = await exportar('rac-de-outra-pessoa');

    expect(resposta.status).toBe(404);
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('sem sessão responde 401 e não consulta o RAC', async () => {
    lerSessaoMock.mockResolvedValue(null);

    const resposta = await exportar();

    expect(resposta.status).toBe(401);
    expect(obterRacMock).not.toHaveBeenCalled();
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('RAC parcialmente preenchido também é exportado', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    // RAC no MEIO do fluxo — tratamento assinado, verificação ainda não —, um
    // estado distinto do RAC bem visível (default) e do bare ABERTO. É o recorte
    // que uma guarda de "só exporta se completo" tiraria de quem mais precisa dele.
    obterRacMock.mockResolvedValue(
      rac({
        status: StatusRac.EM_TRATAMENTO,
        acaoImediataEficaz: true,
        analiseData: new Date('2026-07-05T12:00:00Z'),
        assinadoResponsavelProcessoEm: new Date('2026-07-05T13:00:00Z'),
        analiseResponsavel: { nome: 'João Silva', username: 'jsilva' },
        // Verificação (campo 10) ainda vazia: o RAC não está encerrado.
        rgq: null,
        assinadoRgqEm: null,
      }),
    );

    const resposta = await exportar();

    expect(resposta.status).toBe(200);
    expect(renderToBufferMock).toHaveBeenCalledTimes(1);
  });

  // --- Endurecimento contra DoS (Fase C) ---------------------------------
  // Semáforo (`@/lib/limite-render`) e throttle (`@/lib/rate-limit`) são os
  // MÓDULOS REAIS: os casos pré-ocupam vaga / pré-estouram a chave direto neles.

  it('com o semáforo de render cheio responde 503 e não renderiza', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(rac());

    // Ocupa TODAS as vagas antes do GET. O handler autentica e lê o RAC visível,
    // mas não acha vaga para renderizar.
    for (let i = 0; i < MAX_RENDERS_SIMULTANEOS; i += 1) {
      expect(adquirirVagaRender()).toBe(true);
    }

    const resposta = await exportar();

    // 503 "tente de novo já", em vez de aceitar a carga e derrubar o processo.
    expect(resposta.status).toBe(503);
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('com a chave pdf estourada responde 429 e não consulta nem renderiza', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(rac());

    // Pré-estoura o teto do usuário na chave `pdf:<id>`, pelo módulo real.
    for (let i = 0; i < MAX_TENTATIVAS; i += 1) {
      registrarFalha(chavePdf(SESSAO_COMUM.id));
    }

    const resposta = await exportar();

    // O throttle vem ANTES da leitura: bloqueado, o handler nem consulta o RAC
    // nem entra no render caro.
    expect(resposta.status).toBe(429);
    expect(obterRacMock).not.toHaveBeenCalled();
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('a exportação bem-sucedida é contabilizada no throttle de PDF', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(rac());

    // Ao contrário do login (que ZERA a chave ao acertar a senha), cada download
    // conta: MAX_TENTATIVAS exportações bem-sucedidas esgotam a cota do usuário.
    for (let i = 0; i < MAX_TENTATIVAS; i += 1) {
      const resposta = await exportar();
      expect(resposta.status).toBe(200);
      await resposta.arrayBuffer();
    }

    // A próxima já nasce bloqueada — prova de que o sucesso NÃO limpou a chave.
    obterRacMock.mockClear();
    renderToBufferMock.mockClear();
    const bloqueada = await exportar();

    expect(bloqueada.status).toBe(429);
    expect(obterRacMock).not.toHaveBeenCalled();
    expect(renderToBufferMock).not.toHaveBeenCalled();
  });

  it('a vaga do semáforo é liberada após um 200', async () => {
    lerSessaoMock.mockResolvedValue(SESSAO_COMUM);
    obterRacMock.mockResolvedValue(rac());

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
