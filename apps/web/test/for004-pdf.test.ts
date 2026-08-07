import { renderToBuffer } from '@react-pdf/renderer';
import { describe, it, expect } from 'vitest';

import { Disposicao, StatusRnc, TipoNaoConformidade } from '@rnc/core';

import { elementoFor004 } from '@/app/(app)/rnc/[id]/pdf/documento';
import type { RncDetalhe } from '@/lib/consulta-rnc';
import { documentoFor004 } from '@/lib/for004';

/**
 * O FOR 004 impresso cabe em **uma folha A4** (@rnc/web, pdf/documento.tsx).
 *
 * §8 pede *"replicando o layout do FOR 004"*, e o formulário aprovado é de **uma
 * folha só** — as três faixas (EMITENTE, RESPONSÁVEL DA TRATATIVA, GESTÃO DA
 * QUALIDADE) e o `FOR 004 - VER 01` no pé, tudo na mesma página. Uma RNC de
 * conteúdo normal que sai em duas folhas não é o FOR 004: é um relatório de duas
 * folhas, e quem arquiva recebe uma segunda página com três campos soltos.
 *
 * ## Por que este arquivo existe, se "componente React não se testa aqui"
 *
 * A regra do reference doc (`rnc-web.md`) mira **componente de tela**: o
 * ambiente é `node`, sem DOM, e testar `<button>` exigiria jsdom. `@react-pdf`
 * não usa DOM — ele roda o Yoga em WASM e devolve um binário. O que se afirma
 * aqui **não é marcação**: é quantas folhas o documento ocupou, a única coisa
 * que `lib/for004.ts` (puro) não consegue afirmar sozinho, porque quem tem as
 * medidas é o desenho.
 *
 * ## O que é regressão e o que não é
 *
 * - **Regressão:** RNC com uma linha por campo saindo em duas folhas. Foi o que
 *   aconteceu: o layout original pedia 883–912 pt de altura contra os 841,89 pt
 *   do A4, e **todo** documento com as três seções assinadas quebrava.
 * - **Não é regressão:** descrição de 5.000 caracteres (§5.4) virar a folha.
 *   Nenhum layout cabe 5.000 caracteres em uma página, e truncar o texto de um
 *   documento assinado seria pior que a segunda folha. É por isso que o rodapé é
 *   `fixed` — e o último caso deste arquivo trava esse comportamento, para que
 *   ninguém "conserte" a quebra legítima com um corte de conteúdo.
 *
 * A `FOLGA_EM_LINHAS` é o que separa "cabe" de "cabe por um fio": um layout que
 * fecha em 841,88 pt passaria no teste e voltaria a quebrar no primeiro campo
 * com uma palavra a mais.
 */

/** Linhas extras de descrição que ainda têm de caber, além do preenchimento. */
const FOLGA_EM_LINHAS = 5;

const PESSOA = { nome: 'Administrador da Qualidade', username: 'admin' };

const D = (iso: string) => new Date(iso);

/** RNC recém-aberta; cada cenário altera só o que precisa. */
function rnc(dados: Partial<RncDetalhe> = {}): RncDetalhe {
  return {
    id: 'rnc-1',
    numero: '0001/2026',
    ano: 2026,
    sequencial: 1,
    status: StatusRnc.ABERTA,

    // Seção 1 — Emitente
    dataAbertura: D('2026-07-22T12:00:00Z'),
    dataOcorrido: D('2026-07-21T12:00:00Z'),
    tipos: [TipoNaoConformidade.PRODUTO_SERVICO],
    terceiroEnvolvido: null,
    descricao: 'Peça recebida fora da especificação dimensional.',
    assinadoEmitenteEm: D('2026-07-22T12:28:00Z'),
    emitente: PESSOA,
    emitenteSetor: { nome: 'Gestão da Qualidade' },

    // Seção 2 — Tratativa
    designadoEm: null,
    disposicoes: [],
    disposicaoOutro: null,
    descricaoDisposicao: null,
    dataResolucao: null,
    assinadoResponsavelEm: null,
    responsavelId: null,
    responsavel: null,
    responsavelSetor: null,
    designadoPor: null,

    // Seção 3 — Eficácia
    dataReinspecao: null,
    solucaoAdequada: null,
    numeroRacLegado: null,
    observacoes: null,
    assinadoRgqEm: null,
    rgq: null,

    // Cancelamento (E7)
    canceladoEm: null,
    justificativaCancelamento: null,
    canceladoPor: null,

    ...dados,
  };
}

/** RNC encerrada eficaz — as três seções assinadas, uma linha por campo. */
function rncCompleta(dados: Partial<RncDetalhe> = {}): RncDetalhe {
  return rnc({
    status: StatusRnc.ENCERRADA_EFICAZ,

    designadoEm: D('2026-07-22T12:00:00Z'),
    disposicoes: [Disposicao.CORRECAO],
    descricaoDisposicao: 'Peça retrabalhada e reinspecionada.',
    dataResolucao: D('2026-07-22T12:00:00Z'),
    assinadoResponsavelEm: D('2026-07-22T20:16:00Z'),
    responsavelId: 'usuario-2',
    responsavel: PESSOA,
    responsavelSetor: { nome: 'Gestão da Qualidade' },
    designadoPor: PESSOA,

    dataReinspecao: D('2026-07-22T12:00:00Z'),
    solucaoAdequada: true,
    observacoes: 'Nenhuma reincidência em 30 dias.',
    assinadoRgqEm: D('2026-07-22T20:16:00Z'),
    rgq: PESSOA,

    ...dados,
  });
}

/**
 * O pior caso de altura sem texto longo: **todas** as caixas marcadas (que é o
 * que enche as linhas de marcação), o campo condicional de terceiro preenchido
 * e a disposição "Outro" descrita.
 */
const TUDO_MARCADO: Partial<RncDetalhe> = {
  tipos: [
    TipoNaoConformidade.PRODUTO_SERVICO,
    TipoNaoConformidade.PROVEDORES_EXTERNOS,
    TipoNaoConformidade.RECLAMACAO_CLIENTES,
    TipoNaoConformidade.FALHA_PROCESSOS_INTERNOS,
  ],
  disposicoes: [
    Disposicao.CORRECAO,
    Disposicao.DEVOLUCAO_FORNECEDOR,
    Disposicao.RETORNO_SUSPENSAO_SERVICOS,
    Disposicao.INFORMACAO_CLIENTE,
    Disposicao.OUTRO,
  ],
  disposicaoOutro: 'Substituição integral do lote junto ao fornecedor.',
  terceiroEnvolvido: 'Fornecedor Alfa Indústria e Comércio Ltda.',
};

/**
 * Quantas folhas o PDF ocupou.
 *
 * Conta os objetos `/Type /Page` do binário — o `(?!s)` exclui o `/Type /Pages`
 * do nó raiz da árvore de páginas, que casaria com o mesmo prefixo.
 */
async function folhas(dados: RncDetalhe): Promise<number> {
  const pdf = await renderToBuffer(elementoFor004(documentoFor004(dados)));
  // `latin1` e não `utf8`: o buffer é binário e um byte inválido em UTF-8 viraria
  // U+FFFD, podendo corromper uma ocorrência de `/Type /Page` na contagem.
  const ocorrencias = pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g);
  return ocorrencias === null ? 0 : ocorrencias.length;
}

/** A mesma descrição, com `extras` linhas a mais — o corpo de prova da folga. */
function descricaoCom(extras: number): string {
  return [
    'Peça recebida fora da especificação dimensional.',
    ...Array.from({ length: extras }, (_, i) => `Linha adicional de contexto ${i + 1}.`),
  ].join('\n');
}

describe('FOR 004 em PDF — paginação', () => {
  const cenarios: Array<[string, RncDetalhe]> = [
    ['recém-aberta, só a seção 1 assinada', rnc()],
    [
      'em tratativa, com responsável designado',
      rnc({
        status: StatusRnc.EM_TRATATIVA,
        responsavelId: 'usuario-2',
        responsavel: PESSOA,
        responsavelSetor: { nome: 'Gestão da Qualidade' },
        designadoPor: PESSOA,
        designadoEm: D('2026-07-22T12:00:00Z'),
      }),
    ],
    ['encerrada eficaz', rncCompleta()],
    [
      'encerrada ineficaz, com nº da RAC em destaque',
      rncCompleta({
        status: StatusRnc.ENCERRADA_INEFICAZ,
        solucaoAdequada: false,
        numeroRacLegado: 'RAC 0007/2026',
        observacoes: null,
      }),
    ],
    [
      'cancelada, com a justificativa na faixa',
      rnc({
        status: StatusRnc.CANCELADA,
        canceladoEm: D('2026-07-22T12:00:00Z'),
        canceladoPor: PESSOA,
        justificativaCancelamento: 'Aberta em duplicidade com a RNC 0002/2026.',
      }),
    ],
    ['encerrada eficaz com todas as caixas marcadas', rncCompleta(TUDO_MARCADO)],
  ];

  it.each(cenarios)('cabe em uma folha A4: %s', async (_nome, dados) => {
    expect(await folhas(dados)).toBe(1);
  });

  it.each(cenarios)(
    `ainda cabe com ${FOLGA_EM_LINHAS} linhas a mais de descrição: %s`,
    async (_nome, dados) => {
      expect(
        await folhas({ ...dados, descricao: descricaoCom(FOLGA_EM_LINHAS) }),
      ).toBe(1);
    },
  );

  /**
   * A fronteira dos campos curtos.
   *
   * `terceiroEnvolvido` e `disposicaoOutro` são `largura: 'meia'` — rótulo e
   * valor na mesma linha, em meia coluna — mas aceitam 200 caracteres
   * (`MAX_TERCEIRO_ENVOLVIDO`, `MAX_DISPOSICAO_OUTRO`). No limite eles quebram em
   * várias linhas **dentro** da meia coluna, e o documento tem de continuar
   * cabendo: é exatamente o caso que a reclassificação de `'inteira'` para
   * `'meia'` criou, e o que provaria que ela foi longe demais.
   */
  it('cabe em uma folha com os campos curtos no limite de 200 caracteres', async () => {
    const noLimite = (prefixo: string) => `${prefixo} `.repeat(200).slice(0, 200).trim();

    expect(
      await folhas(
        rncCompleta({
          ...TUDO_MARCADO,
          terceiroEnvolvido: noLimite('Fornecedor'),
          disposicaoOutro: noLimite('Tratativa'),
        }),
      ),
    ).toBe(1);
  });

  /**
   * A contraprova. Sem ela, "cabe em uma folha" poderia ser satisfeito cortando
   * o texto — e o teste acima passaria enquanto o documento assinado perdia
   * conteúdo. §5.4 dá 5.000 caracteres à descrição: eles saem inteiros, na
   * segunda folha se preciso, com o rodapé `fixed` identificando-a.
   */
  it('deixa a descrição de 5.000 caracteres transbordar em vez de cortá-la', async () => {
    const longa = 'Desvio observado na inspeção de recebimento. '.repeat(112);
    expect(longa.length).toBeGreaterThan(5_000 - 45);

    expect(await folhas(rncCompleta({ descricao: longa }))).toBeGreaterThan(1);
  });
});
