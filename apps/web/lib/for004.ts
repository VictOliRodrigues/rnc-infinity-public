import { textoAssinatura } from '@rnc/core';

import type { RncDetalhe } from './consulta-rnc';
import {
  encerramentoDo,
  estadoEficacia,
  estadoTratativa,
  type FaixaEncerramento,
} from './detalhe-rnc';
import { DISPOSICOES_SELECIONAVEIS, rotuloDisposicao } from './disposicoes-rnc';
import { formatarData, formatarDataHora } from './format';
import { TIPOS_SELECIONAVEIS, rotuloTipo } from './tipos-rnc';

/**
 * Montagem do FOR 004 para exportação em PDF (escopo §8) — E9 · T9.1 e T9.2.
 *
 * §8 é explícito: *"PDF | Geração no servidor, replicando o layout do FOR
 * 004"*. Este módulo é a parte **pura** disso — dada a RNC, o que o papel diz.
 * Ele não sabe desenhar: quem desenha é `app/(app)/rnc/[id]/pdf/documento.tsx`,
 * em componentes `@react-pdf`, e não decide nada.
 *
 * A divisão é a mesma de `detalhe-rnc.ts` × `secoes.tsx` (E5) e de
 * `historico-rnc.ts` × `historico.tsx` (E8), e pelo mesmo motivo: o ambiente de
 * teste é `node`, sem DOM, e componente React não se testa aqui
 * (`rnc-web.md`). Regra de leitura mora em `lib/`.
 *
 * Cinco decisões sustentam o módulo:
 *
 * 1. **As caixas de marcação saem do ENUM**, via `TIPOS_SELECIONAVEIS` e
 *    `DISPOSICOES_SELECIONAVEIS` — nunca da lista marcada na RNC. É o que faz o
 *    documento mostrar as quatro caixas de tipo (§5.4) e as cinco de disposição
 *    (§5.6) **mesmo em branco**, como no formulário impresso. Derivá-las de
 *    `rnc.tipos` faria o PDF de uma RNC recém-aberta sair sem caixa nenhuma — e
 *    deixaria de ser o FOR 004.
 * 2. **A frase de seção vazia e a faixa de encerramento são REUSADAS** de
 *    `detalhe-rnc.ts` (`estadoTratativa`, `estadoEficacia`, `encerramentoDo`).
 *    Tela e PDF dizem a mesma coisa sobre a mesma RNC, ou o documento contradiz
 *    o sistema. Frases novas aqui seriam a segunda fonte da mesma regra.
 * 3. **O carimbo sai de `textoAssinatura` (core, §4) + `formatarDataHora`** — os
 *    mesmos dois que o `CarimboAssinatura` da tela usa. Nenhuma montagem à mão:
 *    no papel, é ele que ocupa o lugar da linha de assinatura manuscrita (T9.1).
 * 4. **Valor ausente vira travessão, nunca string vazia.** Campo em branco no
 *    papel parece campo que alguém esqueceu; o travessão diz "não se aplica /
 *    ainda não chegou". É o mesmo que o `Campo` de `secoes.tsx` faz na tela.
 * 5. **Nada aqui lança.** Valor inesperado vindo do banco (dado migrado do
 *    papel em T10.3, coluna alterada à mão) não pode impedir a exportação de um
 *    documento já assinado — mesma política de `rotuloStatus` e `rotuloTipo`.
 *
 * **O que este módulo NÃO faz, de propósito:**
 *
 * - **Não lê o banco.** Recebe o `RncDetalhe` que `lib/consulta-rnc.ts` já
 *   entregou, com a visibilidade aplicada no `where`. E9 não abriu consulta
 *   nova ao delegate de RNC do Prisma: a varredura do reference doc continua
 *   devolvendo os mesmos dois arquivos de E5.
 * - **Não leva a marca "(corrigido)" (T8.3) para o papel.** Ela deriva do
 *   `LogAuditoria` e existe para quem lê a tela; o FOR 004 impresso é o
 *   **documento**, não a trilha, e não tem campo para recebê-la. Quem quer o
 *   antes/depois abre o histórico no detalhe.
 */

/** Identificação da versão do formulário aprovado, no rodapé de toda página. */
export const RODAPE_FOR004 = 'FOR 004 - VER 01';

/** Título do documento impresso. */
export const TITULO_FOR004 = 'RELATÓRIO DE NÃO CONFORMIDADE';

/** O que ocupa o lugar de um valor que não existe — ver decisão 4. */
const AUSENTE = '—';

/** Prefixo do arquivo baixado; sozinho, é o nome degradado de último recurso. */
const PREFIXO_ARQUIVO = 'RNC';

/** Uma caixa do formulário: o rótulo impresso e se está marcada. */
export type MarcacaoFor004 = { rotulo: string; marcada: boolean };

/**
 * Um par rótulo/valor do documento.
 *
 * `largura` é a única dica de layout que a montagem dá ao desenho, e o critério
 * é o **tamanho do valor**, não a importância do campo:
 *
 * - `'inteira'` — campo de **parágrafo**, dos que aceitam 5000 caracteres
 *   (descrição, descrição da disposição, observações). Ocupa a linha toda e o
 *   desenho empilha o rótulo sobre o valor, como as caixas cinzas do papel.
 * - `'meia'` — campo **curto**, de uma linha: sai a duas colunas e o desenho
 *   põe rótulo e valor lado a lado (*"Setor: Gestão da Qualidade"*).
 *
 * O critério é literal: `terceiroEnvolvido` e `disposicaoOutro` param em 200
 * caracteres (`MAX_TERCEIRO_ENVOLVIDO`, `MAX_DISPOSICAO_OUTRO`) e são `'meia'`,
 * ainda que o papel lhes dê uma linha inteira. Marcá-los como parágrafo custava
 * duas linhas de folha cada e ajudava a empurrar o documento para a segunda
 * página — ver a nota de orçamento vertical em `pdf/documento.tsx`.
 */
export type CampoFor004 = {
  rotulo: string;
  valor: string;
  largura: 'meia' | 'inteira';
};

/** Uma das três seções do FOR 004. */
export type SecaoFor004 = {
  numero: 1 | 2 | 3;
  titulo: string;
  /** Assinada (§4) — é o carimbo que fecha a seção, não o status. */
  preenchida: boolean;
  /** Frase de espera da seção ainda não preenchida; `null` quando fechada. */
  aguardando: string | null;
  campos: CampoFor004[];
  /** As caixas do formulário. Vazio na seção 3, que não tem marcação. */
  marcacoes: MarcacaoFor004[];
  /** Pergunta acima das caixas; `null` quando não há caixas. */
  tituloMarcacoes: string | null;
  /** `textoAssinatura` já pronto, ou `null` quando ninguém assinou. */
  carimbo: string | null;
};

/** O FOR 004 inteiro, pronto para ser desenhado. */
export type DocumentoFor004 = {
  numero: string;
  titulo: string;
  rodape: string;
  /** Desfecho da RNC encerrada; `null` enquanto ela está em aberto. */
  encerramento: FaixaEncerramento | null;
  secoes: [SecaoFor004, SecaoFor004, SecaoFor004];
};

/** Texto utilizável, ou o travessão — só-espaços conta como ausente. */
function texto(valor: string | null | undefined): string {
  const limpo = valor?.trim();
  return limpo ? limpo : AUSENTE;
}

/** Data no padrão do sistema (`dd/mm/aaaa`, fuso de São Paulo), ou travessão. */
function data(valor: Date | null | undefined): string {
  if (valor === null || valor === undefined) return AUSENTE;
  return texto(formatarData(valor));
}

/** Sim/Não do papel — `null` (ainda não respondido) vira travessão. */
function simNao(valor: boolean | null | undefined): string {
  if (valor === null || valor === undefined) return AUSENTE;
  return valor ? 'Sim' : 'Não';
}

/**
 * O carimbo de assinatura de uma seção, ou `null`.
 *
 * `null` é decisão, não ausência dela: carimbo em seção não assinada seria
 * assinatura em branco — o documento impresso diria que alguém assinou o que
 * não preencheu. Exige as **duas** pontas (a pessoa e o instante): uma linha
 * inconsistente do banco não pode produzir "Assinado eletronicamente por
 * undefined".
 */
function carimbo(
  pessoa: { nome: string; username: string } | null,
  assinadoEm: Date | null,
): string | null {
  if (pessoa === null || assinadoEm === null) return null;

  return textoAssinatura({
    nome: pessoa.nome,
    username: pessoa.username,
    dataHoraFormatada: formatarDataHora(assinadoEm),
  });
}

/**
 * As caixas de uma marcação múltipla do FOR 004.
 *
 * As **canônicas** vêm do enum, na ordem do formulário impresso, marcadas ou
 * não (decisão 1). Valores gravados que não estão no enum são acrescentados
 * **depois**, com o rótulo neutro de fallback e marcados: descartá-los faria o
 * documento impresso omitir uma não conformidade que está gravada na RNC, e
 * lançar impediria a exportação de um documento já assinado (decisão 5).
 */
function marcacoes<T extends string>(
  opcoes: readonly T[],
  escolhidos: readonly T[] | null | undefined,
  rotulo: (valor: T) => string,
): MarcacaoFor004[] {
  const marcados = escolhidos ?? [];

  const canonicas = opcoes.map((opcao) => ({
    rotulo: rotulo(opcao),
    marcada: marcados.includes(opcao),
  }));

  const foraDoEnum = marcados
    .filter((escolhido) => !opcoes.includes(escolhido))
    .map((escolhido) => ({ rotulo: rotulo(escolhido), marcada: true }));

  return [...canonicas, ...foraDoEnum];
}

/**
 * Seção 1 — Identificação e emitente (§5.4).
 *
 * `aguardando` é sempre `null`, como em `secoes.tsx`: a abertura só grava
 * depois da assinatura (E4), então esta seção nasce fechada e nunca tem frase
 * de espera para exibir.
 */
function secaoEmitente(rnc: RncDetalhe): SecaoFor004 {
  return {
    numero: 1,
    titulo: 'Identificação e emitente',
    preenchida: rnc.assinadoEmitenteEm !== null,
    aguardando: null,
    campos: [
      { rotulo: 'RNC Nº', valor: texto(rnc.numero), largura: 'meia' },
      { rotulo: 'Data de abertura', valor: data(rnc.dataAbertura), largura: 'meia' },
      { rotulo: 'Emitente', valor: texto(rnc.emitente.nome), largura: 'meia' },
      {
        rotulo: 'Setor do emitente',
        valor: texto(rnc.emitenteSetor.nome),
        largura: 'meia',
      },
      { rotulo: 'Data do ocorrido', valor: data(rnc.dataOcorrido), largura: 'meia' },
      // Condicional de §5.4 (aparece com PROVEDORES_EXTERNOS ou
      // RECLAMACAO_CLIENTES). No papel o campo é impresso sempre — some da
      // tela, nunca da folha —, e vem em branco quando não se aplica.
      {
        rotulo: 'Cliente / fornecedor envolvido',
        valor: texto(rnc.terceiroEnvolvido),
        largura: 'meia',
      },
      {
        rotulo: 'Descrição detalhada',
        valor: texto(rnc.descricao),
        largura: 'inteira',
      },
    ],
    marcacoes: marcacoes(TIPOS_SELECIONAVEIS, rnc.tipos, rotuloTipo),
    tituloMarcacoes: 'Não conformidade identificada',
    carimbo: carimbo(rnc.emitente, rnc.assinadoEmitenteEm),
  };
}

/** Seção 2 — Tratativa (§5.6). O estado vem de `detalhe-rnc.ts` (decisão 2). */
function secaoTratativa(rnc: RncDetalhe): SecaoFor004 {
  const estado = estadoTratativa(rnc);

  return {
    numero: 2,
    titulo: 'Tratativa',
    preenchida: estado.preenchida,
    aguardando: estado.aguardando,
    campos: [
      { rotulo: 'Responsável', valor: texto(rnc.responsavel?.nome), largura: 'meia' },
      {
        rotulo: 'Setor do responsável',
        valor: texto(rnc.responsavelSetor?.nome),
        largura: 'meia',
      },
      {
        rotulo: 'Designado por',
        valor: texto(rnc.designadoPor?.nome),
        largura: 'meia',
      },
      { rotulo: 'Designado em', valor: data(rnc.designadoEm), largura: 'meia' },
      {
        rotulo: 'Outra disposição',
        valor: texto(rnc.disposicaoOutro),
        largura: 'meia',
      },
      {
        rotulo: 'Descrição detalhada da disposição',
        valor: texto(rnc.descricaoDisposicao),
        largura: 'inteira',
      },
      {
        rotulo: 'Data da resolução',
        valor: data(rnc.dataResolucao),
        largura: 'meia',
      },
    ],
    marcacoes: marcacoes(DISPOSICOES_SELECIONAVEIS, rnc.disposicoes, rotuloDisposicao),
    tituloMarcacoes: 'Disposição',
    carimbo: carimbo(rnc.responsavel, rnc.assinadoResponsavelEm),
  };
}

/**
 * Seção 3 — Verificação da eficácia (§5.7).
 *
 * Única seção **sem marcação múltipla**: `marcacoes: []` e `tituloMarcacoes:
 * null` são a forma de dizer que não há caixa nenhuma no papel aqui, e não
 * "esqueci de montar".
 *
 * O nº da RAC aparece como campo **e** no destaque da faixa de encerramento
 * (§5.7 — "em destaque no detalhe e no PDF"): no corpo ele fica no lugar do
 * papel; na faixa, onde é lido de longe.
 */
function secaoEficacia(rnc: RncDetalhe): SecaoFor004 {
  const estado = estadoEficacia(rnc);

  return {
    numero: 3,
    titulo: 'Verificação da eficácia',
    preenchida: estado.preenchida,
    aguardando: estado.aguardando,
    campos: [
      {
        rotulo: 'Responsável pela Gestão da Qualidade',
        valor: texto(rnc.rgq?.nome),
        largura: 'meia',
      },
      {
        rotulo: 'Data da reinspeção',
        valor: data(rnc.dataReinspecao),
        largura: 'meia',
      },
      {
        rotulo: 'A solução foi adequada?',
        valor: simNao(rnc.solucaoAdequada),
        largura: 'meia',
      },
      { rotulo: 'Nº da RAC', valor: texto(rnc.numeroRacLegado), largura: 'meia' },
      { rotulo: 'Observações', valor: texto(rnc.observacoes), largura: 'inteira' },
    ],
    marcacoes: [],
    tituloMarcacoes: null,
    carimbo: carimbo(rnc.rgq, rnc.assinadoRgqEm),
  };
}

/**
 * O FOR 004 de uma RNC, na forma que o papel tem.
 *
 * Recebe `RncDetalhe` — o mesmo documento que o detalhe (§5.8) consome — e não
 * um tipo próprio e estreito: aqui o formulário imprime **quase todos** os
 * campos do `select`, e amarrar-se ao retorno da consulta é o que faz um campo
 * removido de `SELECAO_DETALHE` quebrar a compilação em vez de sumir em
 * silêncio da folha assinada.
 *
 * Sempre devolve as três seções, em qualquer estado: exportar é de §6 "quem
 * enxerga o RNC", em "qualquer" estado, e **RNC parcialmente preenchida também
 * exporta** (T9.2).
 */
export function documentoFor004(rnc: RncDetalhe): DocumentoFor004 {
  return {
    numero: rnc.numero,
    titulo: TITULO_FOR004,
    rodape: RODAPE_FOR004,
    encerramento: encerramentoDo(rnc),
    secoes: [secaoEmitente(rnc), secaoTratativa(rnc), secaoEficacia(rnc)],
  };
}

/**
 * O nome do arquivo baixado, a partir do número da RNC.
 *
 * O número é `0001/2026` (§7) e o destino é um cabeçalho HTTP
 * (`Content-Disposition: attachment; filename="…"`), onde:
 *
 * - **`/` é separador de caminho** e produz nome quebrado ao salvar;
 * - **`"` fecha o `filename`** antes da hora e transforma o resto em lixo de
 *   cabeçalho. O número vem do banco, não do cliente — mas "vem do banco" não é
 *   o mesmo que "é seguro num cabeçalho", e a coluna já foi editada à mão em
 *   migração de dado do papel (T10.3).
 *
 * A barra vira hífen (o número continua legível); o que sobra fora de
 * `[A-Za-z0-9-]` é descartado. Nunca devolve string vazia: um `filename=""`
 * faz o navegador salvar como "download", sem extensão.
 */
export function nomeArquivoFor004(numero: string): string {
  const base = (numero ?? '')
    .replace(/\//g, '-')
    .replace(/[^A-Za-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  return base === '' ? `${PREFIXO_ARQUIVO}.pdf` : `${PREFIXO_ARQUIVO}-${base}.pdf`;
}
