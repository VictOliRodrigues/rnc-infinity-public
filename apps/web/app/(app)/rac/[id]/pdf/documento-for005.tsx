import type { ReactElement } from 'react';

import { Document, type DocumentProps, Page, StyleSheet, Text, View } from '@react-pdf/renderer';

import type { CampoFor005, DocumentoFor005, SecaoFor005 } from '@/lib/for005';

/**
 * O FOR 005 desenhado (§7.5 do módulo) — E12 · T12.4. Espelha `pdf/documento.tsx`
 * (FOR 004).
 *
 * **Só desenha.** Nenhuma decisão de conteúdo mora aqui: o que o documento diz é
 * `lib/for005.ts`, puro e testado. Mora ao lado da rota porque ela é sua única
 * consumidora.
 *
 * Decisões de layout herdadas do FOR 004: campo curto é rótulo+valor na mesma
 * linha (o valor em negrito, a distinção que na impressão preto e branco precisa
 * ser peso); rodapé `fixed` em toda folha (`For 005 - Ver.01`); seção não
 * preenchida leva a frase de espera em itálico, não opacidade; carimbo no lugar da
 * linha de assinatura; fonte Helvetica (padrão do PDF, cobre o pt-BR e o
 * travessão do carimbo).
 */

const MARGEM = 34;
const BASE_RODAPE = 16;
const ALTURA_RODAPE = 1 + 3 + 8 * 1.3;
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
  cabecalho: {
    borderBottomWidth: 1.5,
    borderBottomColor: '#000000',
    paddingBottom: 6,
    marginBottom: 10,
  },
  tituloDocumento: { fontFamily: 'Helvetica-Bold', fontSize: 13, textAlign: 'center' },
  numeroDocumento: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 3,
  },
  encerramento: { borderWidth: 1, borderColor: '#000000', padding: 6, marginBottom: 10 },
  encerramentoTitulo: { fontFamily: 'Helvetica-Bold', fontSize: 10 },
  destaqueRotulo: { fontSize: 8, marginTop: 4 },
  destaqueValor: { fontFamily: 'Helvetica-Bold', fontSize: 12 },
  secao: { borderWidth: 1, borderColor: '#000000', marginBottom: 8 },
  secaoCabecalho: {
    borderBottomWidth: 1,
    borderBottomColor: '#000000',
    paddingVertical: 3,
    paddingHorizontal: 5,
  },
  secaoTitulo: { fontFamily: 'Helvetica-Bold', fontSize: 10 },
  secaoCorpo: { padding: 5 },
  aguardando: { fontFamily: 'Helvetica-Oblique', fontSize: 9, marginBottom: 6 },
  linhaCampos: { flexDirection: 'row', flexWrap: 'wrap' },
  campoLinha: { flexDirection: 'row', width: '50%', paddingRight: 8, marginBottom: 4 },
  linhaRotulo: { fontSize: 9, flexShrink: 0, marginRight: 3 },
  linhaValor: { fontFamily: 'Helvetica-Bold', fontSize: 9, flex: 1 },
  campoBloco: { width: '100%', marginBottom: 4 },
  blocoRotulo: { fontSize: 7.5, marginBottom: 1 },
  blocoValor: { fontSize: 9 },
  carimbo: {
    borderTopWidth: 1,
    borderTopColor: '#000000',
    marginTop: 4,
    paddingTop: 4,
    fontSize: 8.5,
  },
  // ── Plano de ação ──
  planoTitulo: { fontFamily: 'Helvetica-Bold', fontSize: 10, marginBottom: 4 },
  planoLinha: {
    borderWidth: 1,
    borderColor: '#000000',
    padding: 4,
    marginBottom: 4,
  },
  planoDescricao: { fontFamily: 'Helvetica-Bold', fontSize: 9 },
  planoMeta: { fontSize: 8, marginTop: 1 },
  planoStatus: { fontSize: 8, marginTop: 1, fontFamily: 'Helvetica-Oblique' },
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

function pontuar(rotulo: string): string {
  return rotulo.endsWith('?') ? rotulo : `${rotulo}:`;
}

function Campo({ campo }: { campo: CampoFor005 }) {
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

function Secao({ secao }: { secao: SecaoFor005 }) {
  return (
    <View style={estilos.secao} wrap>
      <View style={estilos.secaoCabecalho}>
        <Text style={estilos.secaoTitulo}>{secao.titulo}</Text>
      </View>

      <View style={estilos.secaoCorpo}>
        {secao.aguardando !== null && <Text style={estilos.aguardando}>{secao.aguardando}</Text>}

        <View style={estilos.linhaCampos}>
          {secao.campos.map((campo) => (
            <Campo key={campo.rotulo} campo={campo} />
          ))}
        </View>

        {secao.carimbo !== null && <Text style={estilos.carimbo}>{secao.carimbo}</Text>}
      </View>
    </View>
  );
}

export function DocumentoFor005Pdf({ documento }: { documento: DocumentoFor005 }) {
  return (
    <Document title={`${documento.titulo} ${documento.numero}`}>
      <Page size="A4" style={estilos.pagina}>
        <View style={estilos.cabecalho}>
          <Text style={estilos.tituloDocumento}>{documento.titulo}</Text>
          <Text style={estilos.numeroDocumento}>{documento.numero}</Text>
        </View>

        {documento.encerramento !== null && (
          <View style={estilos.encerramento}>
            <Text style={estilos.encerramentoTitulo}>{documento.encerramento.titulo}</Text>
            {documento.encerramento.destaque !== null && (
              <>
                <Text style={estilos.destaqueRotulo}>{documento.encerramento.destaque.rotulo}</Text>
                <Text style={estilos.destaqueValor}>{documento.encerramento.destaque.valor}</Text>
              </>
            )}
          </View>
        )}

        {documento.secoes.map((secao) => (
          <Secao key={secao.titulo} secao={secao} />
        ))}

        {documento.plano.length > 0 && (
          <View wrap>
            <Text style={estilos.planoTitulo}>Plano de ação</Text>
            {documento.plano.map((linha, indice) => (
              <View key={`${linha.descricao}-${indice}`} style={estilos.planoLinha} wrap={false}>
                <Text style={estilos.planoDescricao}>
                  {linha.tipo} — {linha.descricao}
                </Text>
                <Text style={estilos.planoMeta}>
                  Responsável: {linha.responsavel} · Setor: {linha.setor} · Prazo: {linha.prazo}
                </Text>
                <Text style={estilos.planoStatus}>{linha.status}</Text>
              </View>
            ))}
          </View>
        )}

        <View style={estilos.rodape} fixed>
          <Text>{documento.rodape}</Text>
          <Text
            fixed
            render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}

/**
 * O elemento pronto para `renderToBuffer` — permite que `pdf/route.ts` fique sem
 * JSX (a espinha não carrega marcação). `ReactElement<DocumentProps>` é o tipo que
 * `renderToBuffer` exige.
 */
export function elementoFor005(documento: DocumentoFor005): ReactElement<DocumentProps> {
  return <DocumentoFor005Pdf documento={documento} />;
}
