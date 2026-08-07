import type { ReactElement } from 'react';

import {
  Document,
  type DocumentProps,
  Page,
  StyleSheet,
  Text,
  View,
} from '@react-pdf/renderer';

import type {
  CampoFor004,
  DocumentoFor004,
  MarcacaoFor004,
  SecaoFor004,
} from '@/lib/for004';

/**
 * O FOR 004 desenhado (escopo §8) — E9 · T9.1.
 *
 * **Só desenha.** Nenhuma decisão de conteúdo mora aqui: o que o documento diz
 * é `lib/for004.ts`, puro e testado — mesma divisão de `detalhe-rnc.ts` ×
 * `secoes.tsx` (E5) e de `historico-rnc.ts` × `historico.tsx` (E8), e pelo
 * mesmo motivo: o ambiente de teste é `node`, sem DOM, e componente React não
 * se testa aqui (`rnc-web.md`).
 *
 * Mora **ao lado da rota** porque ela é sua única consumidora — mesmo critério
 * que manteve o modal de designação dentro de `acoes.tsx` (E6).
 *
 * Cinco decisões de layout que não são estética:
 *
 * - **Uma RNC de conteúdo normal cabe em UMA folha.** O FOR 004 aprovado é de
 *   uma folha só, e um documento que vira a página com uma linha por campo não
 *   é o formulário: é um relatório de duas folhas, e quem arquiva recebe uma
 *   segunda página com três campos soltos. Isso é **orçamento vertical**, não
 *   gosto — o A4 tem 841,89 pt e o que é gasto aqui está medido em
 *   `test/for004-pdf.test.ts`, que quebra se alguém devolver o excesso.
 * - **Campo curto é rótulo e valor na MESMA linha** (`largura: 'meia'`); só o
 *   campo de parágrafo (`'inteira'`) empilha rótulo sobre valor. É o que o papel
 *   faz (*"Nome do Emitente: ____"*), e é o que paga o orçamento acima: são 13
 *   campos curtos, e cada um empilhado custava duas linhas mais respiro. O valor
 *   vem em **negrito** — a distinção que na tela é cor, e que na impressão em
 *   preto e branco precisa ser peso.
 * - **Rodapé `fixed`, em toda página.** A descrição detalhada aceita 5000
 *   caracteres (§5.4) e um documento assim **vai** virar a página — cortar o
 *   texto para forçar a folha única seria perder conteúdo de documento
 *   assinado. Sem `fixed`, a identificação do formulário apareceria só na
 *   primeira folha — e sumiria justamente naquela que o auditor pegou solta.
 * - **Marcação é moldura + `×`, nunca cor.** Mesma política do "Parado há" (E5)
 *   e do "(corrigido)" (E8): informação que só existe em cor desaparece na
 *   impressão em preto e branco, que é como este documento vai ser lido.
 * - **Seção não preenchida NÃO é esmaecida por opacidade.** O que na tela é
 *   "ainda não chegou", impresso em preto e branco vira "texto ilegível". Ela
 *   leva a frase de espera, em itálico, no lugar dos campos vazios.
 * - **Fonte Helvetica**, a padrão do PDF — nenhum arquivo TTF embutido. Ela
 *   cobre o pt-BR (`ç`, `ã`, `é`, `õ`, `ú`) e também os dois glifos fora do
 *   ASCII que este documento usa: o **travessão longo (—)** do carimbo de
 *   assinatura, que vem do `textoAssinatura` do core, e o **`×`** da caixa
 *   marcada. Os dois estão na codificação das fontes padrão do PDF, mas são o
 *   ponto de falha mais provável — conferi-los é item do roteiro de T9.3
 *   (`docs/conferencia-for-004.md`). Se algum faltar, a correção é registrar
 *   uma TTF e muda **só este arquivo**.
 *
 * Unidades em **pt** (o padrão do PDF): 1 mm ≈ 2,835 pt, então a margem de
 * 12 mm do formulário é ~34 pt.
 */

/** Margem da folha: 12 mm em pontos. */
const MARGEM = 34;

/** Distância entre o rodapé fixo e a borda inferior da folha. */
const BASE_RODAPE = 16;

/**
 * Altura própria do rodapé: a borda de 1 pt, o respiro de 3 pt e uma linha de
 * 8 pt. É medida, não arredondada para cima "por garantia": cada ponto reservado
 * a mais aqui é um ponto a menos de conteúdo, e era daí que vinha parte da
 * quebra de página — o valor antigo (24) reservava 9 pt que ninguém usava.
 */
const ALTURA_RODAPE = 1 + 3 + 8 * 1.3;

/** Respiro entre o fim do conteúdo e o topo do rodapé. */
const RESPIRO_RODAPE = 6;

const estilos = StyleSheet.create({
  pagina: {
    fontFamily: 'Helvetica',
    fontSize: 9,
    color: '#000000',
    paddingTop: MARGEM,
    paddingHorizontal: MARGEM,
    paddingBottom: BASE_RODAPE + ALTURA_RODAPE + RESPIRO_RODAPE,
    lineHeight: 1.3,
  },

  // ── Cabeçalho ────────────────────────────────────────────────────────
  cabecalho: {
    borderBottomWidth: 1.5,
    borderBottomColor: '#000000',
    paddingBottom: 6,
    marginBottom: 10,
  },
  tituloDocumento: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 13,
    textAlign: 'center',
  },
  numeroDocumento: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 3,
  },

  // ── Faixa de encerramento (§5.7 e §6) ────────────────────────────────
  encerramento: {
    borderWidth: 1,
    borderColor: '#000000',
    padding: 6,
    marginBottom: 10,
  },
  encerramentoTitulo: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
  },
  destaqueRotulo: {
    fontSize: 8,
    marginTop: 4,
  },
  destaqueValor: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 12,
  },

  // ── Seção ────────────────────────────────────────────────────────────
  secao: {
    borderWidth: 1,
    borderColor: '#000000',
    marginBottom: 8,
  },
  secaoCabecalho: {
    borderBottomWidth: 1,
    borderBottomColor: '#000000',
    paddingVertical: 3,
    paddingHorizontal: 5,
  },
  secaoTitulo: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
  },
  secaoCorpo: {
    padding: 5,
  },
  aguardando: {
    fontFamily: 'Helvetica-Oblique',
    fontSize: 9,
    marginBottom: 6,
  },

  // ── Campos ───────────────────────────────────────────────────────────
  linhaCampos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },

  // Campo curto: "Rótulo: valor" em uma linha só, meia coluna.
  campoLinha: {
    flexDirection: 'row',
    width: '50%',
    paddingRight: 8,
    marginBottom: 4,
  },
  linhaRotulo: {
    fontSize: 9,
    // O rótulo não encolhe: quem cede espaço e quebra é o valor. Sem isto, um
    // nome de fornecedor longo espremeria o rótulo até ele quebrar no meio.
    flexShrink: 0,
    marginRight: 3,
  },
  linhaValor: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 9,
    // Toma o que sobrou da coluna — é assim que o valor longo quebra dentro do
    // campo em vez de vazar para fora dele.
    flex: 1,
  },

  // Campo de parágrafo: rótulo acima, valor abaixo, linha inteira.
  campoBloco: {
    width: '100%',
    marginBottom: 4,
  },
  blocoRotulo: {
    fontSize: 7.5,
    marginBottom: 1,
  },
  blocoValor: {
    fontSize: 9,
  },

  // ── Marcações ────────────────────────────────────────────────────────
  blocoMarcacoes: {
    marginTop: 2,
    marginBottom: 6,
  },
  tituloMarcacoes: {
    fontSize: 7.5,
    marginBottom: 3,
  },
  listaMarcacoes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  itemMarcacao: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '50%',
    marginBottom: 3,
  },
  caixa: {
    width: 9,
    height: 9,
    borderWidth: 1,
    borderColor: '#000000',
    marginRight: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marca: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 8,
    lineHeight: 1,
  },
  rotuloMarcacao: {
    fontSize: 8.5,
  },

  // ── Carimbo de assinatura (§4) ───────────────────────────────────────
  carimbo: {
    borderTopWidth: 1,
    borderTopColor: '#000000',
    marginTop: 4,
    paddingTop: 4,
    fontSize: 8.5,
  },

  // ── Rodapé fixo ──────────────────────────────────────────────────────
  rodape: {
    position: 'absolute',
    left: MARGEM,
    right: MARGEM,
    bottom: BASE_RODAPE,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#000000',
    paddingTop: 3,
    fontSize: 8,
  },
});

/** Uma caixa do formulário: moldura sempre, `×` só quando marcada. */
function Marcacao({ marcacao }: { marcacao: MarcacaoFor004 }) {
  return (
    <View style={estilos.itemMarcacao}>
      <View style={estilos.caixa}>
        {marcacao.marcada && <Text style={estilos.marca}>×</Text>}
      </View>
      <Text style={estilos.rotuloMarcacao}>{marcacao.rotulo}</Text>
    </View>
  );
}

/**
 * Os dois-pontos do formulário impresso.
 *
 * É pontuação, não conteúdo — por isso mora aqui e não na montagem. O rótulo que
 * já é pergunta ("A solução foi adequada?") sai sem eles: "adequada?:" não
 * existe em formulário nenhum.
 */
function pontuar(rotulo: string): string {
  return rotulo.endsWith('?') ? rotulo : `${rotulo}:`;
}

/**
 * Um par rótulo/valor. O valor já vem com travessão quando ausente.
 *
 * Campo curto vai em **uma linha** e campo de parágrafo empilha — ver a segunda
 * decisão de layout na nota do módulo. `largura` é a única dica que a montagem
 * dá, e é ela que separa os dois casos.
 */
function Campo({ campo }: { campo: CampoFor004 }) {
  if (campo.largura === 'inteira') {
    return (
      <View style={estilos.campoBloco}>
        <Text style={estilos.blocoRotulo}>{campo.rotulo}</Text>
        <Text style={estilos.blocoValor}>{campo.valor}</Text>
      </View>
    );
  }

  return (
    <View style={estilos.campoLinha}>
      <Text style={estilos.linhaRotulo}>{pontuar(campo.rotulo)}</Text>
      <Text style={estilos.linhaValor}>{campo.valor}</Text>
    </View>
  );
}

/**
 * Uma seção do formulário.
 *
 * A moldura e as caixas de marcação aparecem **sempre**, preenchida ou não: é o
 * que separa "o FOR 004 desta RNC" de "um relatório sobre esta RNC". Quando a
 * seção ainda não foi preenchida, a frase de espera entra acima dos campos.
 */
function Secao({ secao }: { secao: SecaoFor004 }) {
  return (
    <View style={estilos.secao} wrap>
      <View style={estilos.secaoCabecalho}>
        <Text style={estilos.secaoTitulo}>
          {secao.numero}. {secao.titulo}
        </Text>
      </View>

      <View style={estilos.secaoCorpo}>
        {secao.aguardando !== null && (
          <Text style={estilos.aguardando}>{secao.aguardando}</Text>
        )}

        {secao.marcacoes.length > 0 && (
          <View style={estilos.blocoMarcacoes}>
            {secao.tituloMarcacoes !== null && (
              <Text style={estilos.tituloMarcacoes}>{secao.tituloMarcacoes}</Text>
            )}
            <View style={estilos.listaMarcacoes}>
              {secao.marcacoes.map((marcacao, indice) => (
                <Marcacao key={`${marcacao.rotulo}-${indice}`} marcacao={marcacao} />
              ))}
            </View>
          </View>
        )}

        <View style={estilos.linhaCampos}>
          {secao.campos.map((campo) => (
            <Campo key={campo.rotulo} campo={campo} />
          ))}
        </View>

        {/*
          O carimbo ocupa o lugar da linha de assinatura manuscrita do papel
          (§4 · T9.1). Seção não assinada não recebe nada — uma linha em branco
          convidaria alguém a assinar à caneta o que o sistema já controla.
        */}
        {secao.carimbo !== null && <Text style={estilos.carimbo}>{secao.carimbo}</Text>}
      </View>
    </View>
  );
}

/** O FOR 004 completo, em uma ou mais folhas A4. */
export function DocumentoFor004Pdf({ documento }: { documento: DocumentoFor004 }) {
  return (
    <Document title={`${documento.titulo} ${documento.numero}`}>
      <Page size="A4" style={estilos.pagina}>
        <View style={estilos.cabecalho}>
          <Text style={estilos.tituloDocumento}>{documento.titulo}</Text>
          <Text style={estilos.numeroDocumento}>RNC Nº {documento.numero}</Text>
        </View>

        {/*
          Desfecho da RNC encerrada. O nº da RAC vem em destaque (§5.7 — "em
          destaque no detalhe **e no PDF**") e a justificativa do cancelamento
          também (§6): sem ela, o documento diria "cancelada" e nada mais, para
          sempre — não há reabertura nem a quem perguntar (§3).
        */}
        {documento.encerramento !== null && (
          <View style={estilos.encerramento}>
            <Text style={estilos.encerramentoTitulo}>
              {documento.encerramento.titulo}
            </Text>
            {documento.encerramento.destaque !== null && (
              <>
                <Text style={estilos.destaqueRotulo}>
                  {documento.encerramento.destaque.rotulo}
                </Text>
                <Text style={estilos.destaqueValor}>
                  {documento.encerramento.destaque.valor}
                </Text>
              </>
            )}
          </View>
        )}

        {documento.secoes.map((secao) => (
          <Secao key={secao.numero} secao={secao} />
        ))}

        {/* `fixed`: a folha 2 também precisa se identificar — ver nota do módulo. */}
        <View style={estilos.rodape} fixed>
          <Text>{documento.rodape}</Text>
          {/*
            `fixed` também no `Text`: sem ele, o `render` é avaliado uma vez e
            todas as folhas repetiriam "Página 1 de 1".
          */}
          <Text
            fixed
            render={({ pageNumber, totalPages }) =>
              `Página ${pageNumber} de ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}

/**
 * O elemento pronto para `renderToBuffer`.
 *
 * Existe para que `pdf/route.ts` continue sendo um `.ts` sem JSX: o Route
 * Handler é a **espinha** (autenticar → autorizar → montar → renderizar →
 * devolver o binário) e não deveria carregar marcação. Quem monta o elemento é
 * o arquivo que sabe desenhá-lo.
 *
 * O retorno é `ReactElement<DocumentProps>`, e não o `ReactElement` cru: é o que
 * `renderToBuffer` exige, e com o tipo largo a chamada em `route.ts` não
 * compilava. Quem promete um documento renderizável é esta função — não o
 * chamador, com um cast.
 */
export function elementoFor004(documento: DocumentoFor004): ReactElement<DocumentProps> {
  return <DocumentoFor004Pdf documento={documento} />;
}
