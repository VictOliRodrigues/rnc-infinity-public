import { inflateSync } from 'node:zlib';

import { renderToBuffer } from '@react-pdf/renderer';
import { describe, it, expect } from 'vitest';

import { FormaDeteccao, StatusRac, TipoAcaoRac } from '@rnc/core';

import { elementoFor005 } from '@/app/(app)/rac/[id]/pdf/documento-for005';
import type { RacDetalhe } from '@/lib/consulta-rac';
import { RODAPE_FOR005, documentoFor005 } from '@/lib/for005';

/**
 * Paginação do FOR 005 impresso (@rnc/web, pdf/documento-for005.tsx) — E10.
 *
 * ## Por que este arquivo existe
 *
 * A conferência do FOR 004 (T9.3) **reprovou justamente na paginação**: o layout
 * pedia 883–912 pt de altura contra os 841,89 pt de um A4, e todo documento com
 * as três seções assinadas quebrava em duas folhas. Ninguém viu isso na tela —
 * só apareceu porque alguém imprimiu. O RGQ já aprovou o PDF do FOR 005, então
 * este arquivo **não é portão de entrega**: é guarda de regressão.
 *
 * E o FOR 005 tem uma superfície que o FOR 004 não tem: o **plano de ação com N
 * linhas** (campos 3 e 6). A amostra aprovada dificilmente tinha 12 ações — o
 * documento que estoura a folha é o que ninguém exportou ainda. O equivalente do
 * RNC existe e mede folha (`for004-pdf.test.ts`); o do RAC é este.
 *
 * ## Por que um componente React se testa aqui
 *
 * Vale a mesma justificativa do `for004-pdf.test.ts`: a regra do reference doc
 * (`rnc-web.md`) mira **componente de tela** — o ambiente é `node`, sem DOM.
 * `@react-pdf` não usa DOM (roda o Yoga em WASM e devolve um binário), e o que
 * se afirma aqui **não é marcação**: é em quantas folhas o documento coube e o
 * que caiu em cada uma. `lib/for005.ts`, que é puro e já testado em
 * `for005.test.ts`, não consegue afirmar isso sozinho — quem tem as medidas é o
 * desenho.
 *
 * ## O que é regressão e o que não é
 *
 * - **Regressão:** RAC de conteúdo normal (uma linha por campo, plano de 3 ações)
 *   saindo em duas folhas; folha 2 sem o `For 005 - Ver.01`; linha do plano de
 *   ação partida entre folhas; texto de campo truncado para fazer caber.
 * - **Não é regressão:** causa raiz de 20.000 caracteres virando a folha. Nenhum
 *   layout cabe isso em uma página, e truncar o texto de um documento assinado
 *   seria pior que a segunda folha. É por isso que o rodapé é `fixed` e cada
 *   linha do plano é `wrap={false}` — os casos 3 a 5 travam esse comportamento
 *   para que ninguém "conserte" a quebra legítima com um corte de conteúdo.
 */

const RESP_PROCESSO = { nome: 'João Silva', username: 'jsilva' };
const RGQ = { nome: 'Ana Lima', username: 'alima' };

const D = (iso: string) => new Date(iso);

const DETECCAO = D('2026-07-01T12:00:00Z');
const ABERTURA = D('2026-07-01T13:00:00Z');
const ANALISE = D('2026-07-05T12:00:00Z');
const PRAZO = D('2026-07-30T12:00:00Z');
const CONCLUSAO = D('2026-07-06T12:00:00Z');
// 17:30 UTC = 14:30 em São Paulo.
const ASSIN_PROCESSO = D('2026-07-10T17:30:00Z');
const ASSIN_RGQ = D('2026-07-20T17:40:00Z');

/**
 * RAC sintético recém-aberto — a mesma fábrica de `for005.test.ts`, copiada e não
 * importada (o padrão do projeto é fixture local por arquivo de teste).
 */
function rac(dados: Partial<RacDetalhe> = {}): RacDetalhe {
  return {
    id: 'rac-1',
    numero: 'RAC 0001/2026',
    ano: 2026,
    sequencial: 1,
    status: StatusRac.ABERTO,

    // Abertura (§7.1)
    dataDeteccao: DETECCAO,
    dataAbertura: ABERTURA,
    responsavelProcessoId: 'u-resp',
    formaDeteccao: FormaDeteccao.AUDITORIA_INTERNA,
    formaDeteccaoRef: 'AI-2026-03',
    descricaoNc: 'Não conformidade reincidente na etapa de solda.',
    abrangencia: 'Linha 2, turno da tarde.',
    responsavelProcesso: RESP_PROCESSO,
    responsavelProcessoSetor: { nome: 'Produção' },

    // Ação imediata e análise (campos 3, 4)
    acaoImediataEficaz: null,
    analiseData: null,
    analiseObs: null,
    assinadoResponsavelProcessoEm: null,
    analiseResponsavel: null,

    // Causa raiz e desdobramentos (campos 5, 7, 8, 9)
    causaRaiz: null,
    atualizarRiscos: null,
    podeOutrosProcessos: null,
    podeOutrosProcessosDesc: null,
    necessitaMudancaSg: null,

    // Verificação (campo 10)
    rgqId: null,
    implementado: null,
    eficaz: null,
    verificacaoObs: null,
    assinadoRgqEm: null,
    rgq: null,

    // Cancelamento
    canceladoEm: null,
    justificativaCancelamento: null,
    canceladoPor: null,

    // Vínculos (§8 / §4)
    rncOrigemId: null,
    rncOrigem: null,
    novaAcaoDeId: null,
    novaAcaoDe: null,
    novasAcoes: [],

    // Plano de ação (campos 3 e 6)
    acoes: [],

    ...dados,
  } as RacDetalhe;
}

/**
 * Uma linha do plano de ação com **três marcadores únicos e sem acento** —
 * `ACAO-NN` na descrição, `RESP-NN` na meta e `FECH-NN` no status.
 *
 * Os marcadores existem para o caso 4: é por eles que se prova que as três
 * linhas de texto de uma mesma ação caíram na mesma folha. Sem acento porque a
 * decodificação dos glifos devolve WinAnsi lido como latin1 — os dois coincidem
 * de 0xC0 a 0xFF, mas apostar nisso numa asserção é risco de graça.
 *
 * Toda ação nasce **concluída** de propósito: `'Pendente'` é o mesmo texto em
 * todas as linhas e não serviria de marcador do status.
 */
function acaoMarcada(indice: number, tipo: TipoAcaoRac) {
  const nn = String(indice).padStart(2, '0');

  return {
    id: `ra-${nn}`,
    tipo,
    descricao: `ACAO-${nn} Revisar o parametro de corrente da solda e registrar no padrao da celula.`,
    prazo: PRAZO,
    concluida: true,
    concluidaEm: CONCLUSAO,
    responsavelId: `u-${nn}`,
    responsavel: { nome: `RESP-${nn}`, username: `r${nn}` },
    setor: { nome: 'Producao' },
    concluidaPor: { nome: `FECH-${nn}`, username: `f${nn}` },
  };
}

/** As `quantas` primeiras ações do plano: a primeira imediata, o resto corretiva. */
function planoDe(quantas: number) {
  return Array.from({ length: quantas }, (_, i) =>
    acaoMarcada(i + 1, i === 0 ? TipoAcaoRac.IMEDIATA : TipoAcaoRac.CORRETIVA),
  ) as RacDetalhe['acoes'];
}

/**
 * O documento típico que a empresa vai imprimir: RAC encerrado eficaz, campos 1 a
 * 10 preenchidos com texto de tamanho realista e plano de 3 ações.
 */
function racCompleto(dados: Partial<RacDetalhe> = {}): RacDetalhe {
  return rac({
    status: StatusRac.ENCERRADO_EFICAZ,

    acaoImediataEficaz: true,
    analiseData: ANALISE,
    analiseObs: 'Contenção aplicada no turno seguinte; lote segregado e reinspecionado item a item.',
    assinadoResponsavelProcessoEm: ASSIN_PROCESSO,
    analiseResponsavel: RESP_PROCESSO,

    causaRaiz:
      'Ausência de padrão documentado para o parâmetro de corrente da solda MIG na célula 2, o que permitiu ajuste manual por operador a cada troca de turno.',
    atualizarRiscos: true,
    podeOutrosProcessos: true,
    podeOutrosProcessosDesc: 'A célula 1 usa o mesmo equipamento e está sujeita ao mesmo desvio.',
    necessitaMudancaSg: true,

    implementado: true,
    eficaz: true,
    verificacaoObs: 'Trinta dias sem reincidência; padrão publicado e treinamento registrado.',
    assinadoRgqEm: ASSIN_RGQ,
    rgqId: 'u-rgq',
    rgq: RGQ,

    acoes: planoDe(3),

    ...dados,
  });
}

/** O marcador ASCII do enésimo trecho da causa raiz sintética. */
function marcadorCausaRaiz(indice: number): string {
  return `CR-${String(indice).padStart(4, '0')}`;
}

function trechoCausaRaiz(indice: number): string {
  return `${marcadorCausaRaiz(indice)} Análise detalhada da causa raiz e dos desdobramentos observados. `;
}

/**
 * Causa raiz sintética de pelo menos `minimo` caracteres, fatiada em trechos
 * numerados, e o marcador do **último** trecho.
 *
 * A numeração não é enfeite: é o que permite afirmar que o texto saiu inteiro. Um
 * gerador que truncasse o campo para fazer o documento caber continuaria
 * produzindo várias folhas com rodapé — e passaria verde se o teste só contasse
 * folha. O último marcador é a ponta que só existe se nada foi cortado.
 */
function causaRaizCom(minimo: number): { texto: string; ultimoMarcador: string } {
  const quantos = Math.ceil(minimo / trechoCausaRaiz(1).length);

  return {
    texto: Array.from({ length: quantos }, (_, i) => trechoCausaRaiz(i + 1)).join(''),
    ultimoMarcador: marcadorCausaRaiz(quantos),
  };
}

/**
 * Quantas folhas o PDF ocupou.
 *
 * **O mesmo método do `for004-pdf.test.ts`, de propósito.** Existir um segundo
 * jeito de medir folha faria os dois testes divergirem, e um deles passaria a
 * mentir sem ninguém perceber. É também a razão de "cabe em uma folha A4" ser
 * expresso aqui como contagem de páginas e não como altura em pt: o critério de
 * 841,89 pt do plano é o do papel, e quem o traduz é o gerador. Em relação ao
 * FOR 004 só muda de onde vem o buffer — o regex e o `latin1` são os mesmos.
 *
 * Conta os objetos `/Type /Page` do binário — o `(?!s)` exclui o `/Type /Pages`
 * do nó raiz da árvore de páginas, que casaria com o mesmo prefixo.
 */
function contarPaginas(pdf: Buffer): number {
  // `latin1` e não `utf8`: o buffer é binário e um byte inválido em UTF-8 viraria
  // U+FFFD, podendo corromper uma ocorrência de `/Type /Page` na contagem.
  const ocorrencias = pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g);
  return ocorrencias === null ? 0 : ocorrencias.length;
}

/**
 * O texto de cada folha do PDF, uma string por folha.
 *
 * **Por que não basta um `pdf.toString('latin1').includes('For 005')`.** Duas
 * camadas escondem o texto do buffer cru:
 *
 * 1. `renderToBuffer` renderiza com `compress: true` (o default de
 *    `@react-pdf/renderer@4.5.1`), então cada content stream vai deflatado.
 * 2. Mesmo descomprimido, o texto **não é ASCII legível**: `@react-pdf/render`
 *    emite runs de glifos hexadecimais dentro de `[...] TJ` (`encodeGlyphs`). No
 *    caminho de fonte padrão — o nosso, Helvetica — é `glyph.id` em 2 dígitos hex
 *    por caractere, que para as fontes base do PDF é a codificação WinAnsi.
 *
 * Um teste que "consertasse" isso afrouxando a asserção seria pior que nenhum
 * teste. Então o helper desfaz as duas camadas:
 *
 * - recorta cada bloco entre `stream` + quebra de linha e `endstream` (o
 *   `(?<!end)` impede que o próprio `endstream` abra um bloco);
 * - tenta `inflateSync`; se lançar, usa o bloco cru — assim o helper continua
 *   correto no dia em que o `compress` mudar;
 * - fica só com os blocos que têm `BT` **e** `TJ`, que são os content streams das
 *   páginas (um por folha) e não os metadados;
 * - concatena os runs `<hex>` e decodifica, o que rejunta os segmentos que o
 *   kerning tinha separado. O `<<` de dicionário não casa: a regex exige pelo
 *   menos um dígito hex entre os sinais.
 *
 * **A ordem do array NÃO é a ordem das folhas** — o pdfkit finaliza os objetos
 * fora da ordem do documento (verificado: num PDF de 2 páginas o content stream
 * da folha 2 sai primeiro). Nenhuma asserção deste arquivo pode depender do
 * índice significar "folha N"; só de "estão na mesma folha" e "em todas as
 * folhas".
 */
function extrairTextos(pdf: Buffer): string[] {
  const binario = pdf.toString('latin1');
  const textos: string[] = [];

  for (const bloco of binario.matchAll(/(?<!end)stream\r?\n([\s\S]*?)endstream/g)) {
    const bruto = bloco[1];

    let conteudo: string;
    try {
      conteudo = inflateSync(Buffer.from(bruto, 'latin1')).toString('latin1');
    } catch {
      conteudo = bruto;
    }

    // Só content stream de página abre texto (`BT`) e o desenha (`TJ`).
    if (!conteudo.includes('BT') || !conteudo.includes('TJ')) continue;

    const hex = [...conteudo.matchAll(/<([0-9a-fA-F]+)>/g)].map((run) => run[1]).join('');
    textos.push(Buffer.from(hex, 'hex').toString('latin1'));
  }

  return textos;
}

/**
 * As duas medidas do documento, tiradas de **uma única renderização**.
 *
 * Um render por teste, e não um por medida: o caso patológico leva ~0,5 s por
 * render e o timeout padrão do Vitest é 5 s. Renderizar o mesmo documento duas
 * vezes para depois comparar as medidas também embutiria a suposição de que o
 * gerador é determinístico; sobre o **mesmo** buffer, `contarPaginas` e
 * `extrairTextos` continuam sendo dois métodos independentes.
 *
 * O cruzamento entre eles é o que impede o pior modo de falha deste arquivo: se
 * `extrairTextos` deixasse de achar as páginas, devolveria `[]` — e `[].every()`
 * é `true`, ou seja, os casos 3 e 5 passariam a verde sem afirmar nada.
 */
async function medir(dados: RacDetalhe): Promise<{ paginas: number; textos: string[] }> {
  const pdf = await renderToBuffer(elementoFor005(documentoFor005(dados)));

  const paginas = contarPaginas(pdf);
  const textos = extrairTextos(pdf);

  expect(paginas).toBeGreaterThan(0);
  expect(textos).toHaveLength(paginas);

  return { paginas, textos };
}

describe('FOR 005 em PDF — paginação', () => {
  /**
   * O piso. RAC recém-aberto é o documento mais curto que o sistema exporta
   * (campos condicionais em travessão, plano de ação sem linhas): se **ele** já
   * estoura a folha, não existe RAC nenhum que caiba.
   */
  it('RAC mínimo cabe em uma folha A4', async () => {
    const { paginas } = await medir(rac());

    expect(paginas).toBe(1);
  });

  /**
   * O documento típico. É este que a empresa imprime e arquiva — e é exatamente a
   * forma da falha do FOR 004: conteúdo normal, uma linha por campo, saindo em
   * duas folhas porque o layout pedia mais altura do que o A4 tem.
   */
  it('RAC completo com plano de ação de 3 ações não estoura a folha útil', async () => {
    const { paginas } = await medir(racCompleto());

    expect(paginas).toBe(1);
  });

  /**
   * A borda que o FOR 004 não tinha: o plano de ação cresce sem teto.
   *
   * A fixture é o **mesmo `racCompleto` do caso anterior**, que cabe em uma folha
   * com 3 ações — só o plano muda. Isso faz do plano de ação o único motor do
   * crescimento: se as 12 linhas sumissem do documento (o
   * `documento.plano.length > 0` de `documento-for005.tsx` é um guarda que pode
   * quebrar), o RAC voltaria a caber em uma folha e este teste ficaria vermelho.
   * Empilhar aqui uma causa raiz longa mascararia justamente isso — o texto longo
   * é o caso 5.
   *
   * O que não pode acontecer é a folha 2 sair sem o `For 005 - Ver.01`, que é a
   * identificação da versão do formulário aprovado. Folha solta sem versão não é
   * o FOR 005.
   *
   * São 12 ações porque é o número que o plano da épica fixou. O limiar medido é
   * **8** — com 8 linhas o plano já vira a folha. Ou seja, há margem dos dois
   * lados (3 cabe, 12 pagina com folga), e um ajuste pequeno de espaçamento no
   * `planoLinha` não faz este caso oscilar entre verde e vermelho.
   */
  it('RAC com plano de ação longo pagina e repete o rodapé em todas as folhas', async () => {
    const { paginas, textos } = await medir(racCompleto({ acoes: planoDe(12) }));

    expect(paginas).toBeGreaterThanOrEqual(2);
    expect(textos.every((folha) => folha.includes(RODAPE_FOR005))).toBe(true);
  });

  /**
   * O que `wrap={false}` na linha do plano garante.
   *
   * **Não é "nenhuma seção é cortada".** A `Secao` do FOR 005 tem `wrap` por
   * decisão de layout — uma seção com muito texto *deve* poder atravessar a
   * quebra de página, e o caso 5 depende disso. O que é atômico por contrato é a
   * **linha do plano de ação** (`<View style={estilos.planoLinha} wrap={false}>`),
   * e é ela que este caso guarda.
   *
   * Cada ação é um bloco de três textos (descrição, meta com responsável/setor/
   * prazo, e status de conclusão). Se a quebra de página cair no meio, a folha 2
   * abre com "Responsável: Fulano · Prazo: 30/07/2026" sem dizer de qual ação —
   * num documento assinado, isso é ambiguidade, não estética.
   *
   * A prova usa os três marcadores únicos da linha: se `ACAO-07`, `RESP-07` e
   * `FECH-07` estão no mesmo elemento do array, os três textos ficaram na mesma
   * folha.
   */
  it('nenhuma linha do plano de ação é cortada no meio entre folhas', async () => {
    const quantas = 12;
    const { paginas, textos } = await medir(racCompleto({ acoes: planoDe(quantas) }));

    // Sem quebra de página não há o que este caso possa provar.
    expect(paginas).toBeGreaterThanOrEqual(2);

    const onde = (marcador: string) => textos.findIndex((folha) => folha.includes(marcador));

    const folhaDaLinha: number[] = [];

    for (let i = 1; i <= quantas; i += 1) {
      const nn = String(i).padStart(2, '0');

      const naDescricao = onde(`ACAO-${nn}`);
      const naMeta = onde(`RESP-${nn}`);
      const noStatus = onde(`FECH-${nn}`);

      // Achou de fato: `-1` em qualquer um significaria linha sumida do documento.
      expect(naDescricao).toBeGreaterThanOrEqual(0);
      // E as três partes da linha caíram na mesma folha.
      expect(naMeta).toBe(naDescricao);
      expect(noStatus).toBe(naDescricao);

      folhaDaLinha.push(naDescricao);
    }

    // A quebra tem de cair DENTRO do plano — senão o caso fica vacuamente verde.
    // `paginas >= 2` só diz que existe uma quebra em algum lugar do documento: se
    // alguém puser `wrap={false}` no `View` que envolve o plano inteiro, as 12
    // linhas migram juntas para a folha 2, todos os índices ficam iguais e a
    // atomicidade por linha deixa de ser exercitada sem nada ficar vermelho.
    expect(new Set(folhaDaLinha).size).toBeGreaterThanOrEqual(2);
  });

  /**
   * A entrada patológica. Um campo com 20.000 caracteres — muito maior que uma
   * folha inteira — não pode travar o gerador nem lançar: a exportação viraria
   * 500 numa tela de detalhe, e o PDF é justamente o artefato que o auditor pede.
   *
   * E é a contraprova do "cabe em uma folha": sem ela, alguém poderia satisfazer
   * os dois primeiros casos truncando conteúdo de um documento assinado. Contar
   * folha não bastaria — um truncamento de 20.000 para 4.000 caracteres ainda
   * daria várias folhas com rodapé. Por isso a asserção é sobre os marcadores da
   * causa raiz: eles só aparecem se o texto saiu inteiro. `.some()` sobre array
   * vazio é `false`, então falha seguro — e `textos` já veio não-vazio do
   * cruzamento feito em `medir`.
   *
   * As **duas** pontas são conferidas, e não só a última: `slice(0, N)` corta a
   * cauda e `slice(-N)` corta a cabeça. Olhar um lado só deixaria metade dos
   * truncamentos possíveis passando verde.
   */
  it('RAC com texto de campo maior que uma folha inteira não trava a geração', async () => {
    const { texto, ultimoMarcador } = causaRaizCom(20_000);

    const { paginas, textos } = await medir(rac({ causaRaiz: texto }));

    expect(paginas).toBeGreaterThanOrEqual(2);
    expect(textos.every((folha) => folha.includes(RODAPE_FOR005))).toBe(true);
    expect(textos.some((folha) => folha.includes(ultimoMarcador))).toBe(true);
    expect(textos.some((folha) => folha.includes(marcadorCausaRaiz(1)))).toBe(true);
  });
});
