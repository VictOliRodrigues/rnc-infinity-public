import { describe, it, expect } from 'vitest';

import { Disposicao, StatusRnc, TipoNaoConformidade } from '@rnc/core';

import type { RncDetalhe } from '@/lib/consulta-rnc';
import {
  RODAPE_FOR004,
  documentoFor004,
  nomeArquivoFor004,
  type CampoFor004,
  type DocumentoFor004,
  type MarcacaoFor004,
  type SecaoFor004,
} from '@/lib/for004';

/**
 * Testes TDD da montagem do FOR 004 (@rnc/web, lib/for004) — E9 · T9.1 e T9.2.
 *
 * §8 é explícito: *"PDF | Geração no servidor, replicando o layout do FOR 004"*.
 * Este módulo é a parte **pura** disso — dada a RNC, o que o papel diz: as três
 * seções na ordem do formulário, as caixas de marcação (marcadas ou não), os
 * carimbos no lugar das linhas de assinatura e o rodapé de identificação.
 *
 * Mora em `lib/` e não no componente `@react-pdf` pelo mesmo motivo de
 * `detalhe-rnc.ts` × `secoes.tsx` (E5) e de `historico-rnc.ts` × `historico.tsx`
 * (E8): o ambiente de teste é `node`, sem DOM, e componente React não se testa
 * aqui (reference doc `rnc-web.md`). `pdf/documento.tsx` só desenha.
 *
 * Quatro invariantes carregam o arquivo:
 *
 * - **As caixas vêm do ENUM, nunca da lista marcada na RNC.** O formulário em
 *   papel tem as quatro caixas de tipo e as cinco de disposição impressas,
 *   marcadas ou não. Derivá-las de `rnc.tipos` faria o PDF de uma RNC recém
 *   aberta sair sem caixa nenhuma — e deixaria de ser o FOR 004.
 * - **RNC parcialmente preenchida também exporta** (T9.2, terceiro subtask). A
 *   frase de seção vazia é a **mesma** da tela, reusada de `detalhe-rnc.ts`:
 *   tela e PDF dizem a mesma coisa sobre a mesma RNC, ou o documento contradiz o
 *   sistema.
 * - **O carimbo é o `textoAssinatura` do core** (§4), não texto montado à mão. É
 *   ele que ocupa o lugar da linha de assinatura manuscrita (T9.1).
 * - **Valor ausente vira travessão, nunca string vazia.** Campo em branco no
 *   papel parece campo que alguém esqueceu; o travessão diz "não se aplica /
 *   ainda não chegou".
 *
 * Funções puras: sem React, sem Prisma, sem mock.
 */

/** As quatro caixas de tipo do FOR 004 (§5.4) — âncora de cardinalidade. */
const CAIXAS_DE_TIPO = 4;

/** As cinco caixas de disposição do FOR 004 (§5.6) — âncora de cardinalidade. */
const CAIXAS_DE_DISPOSICAO = 5;

/** As três seções do formulário (§5.4, §5.6, §5.7). */
const SECOES_DO_FOR_004 = 3;

const EMITENTE = { nome: 'João da Silva', username: 'jsilva' };
const RESPONSAVEL = { nome: 'Maria Souza', username: 'msouza' };
const RESPONSAVEL_QUALIDADE = { nome: 'Ana Lima', username: 'alima' };

// Instantes ao meio-dia UTC: o dia civil é o mesmo em São Paulo, então a data
// formatada não depende de o teste rodar de madrugada.
const ABERTURA = new Date('2026-07-01T12:00:00Z');
const OCORRIDO = new Date('2026-06-28T12:00:00Z');
const RESOLUCAO = new Date('2026-07-10T12:00:00Z');
const REINSPECAO = new Date('2026-07-18T12:00:00Z');

// 17:32 UTC = 14:32 em São Paulo — a hora do exemplo do escopo §4.
const ASSINATURA_EMITENTE = new Date('2026-07-20T17:32:00Z');
const ASSINATURA_RESPONSAVEL = new Date('2026-07-21T13:05:00Z');
const ASSINATURA_RGQ = new Date('2026-07-22T14:40:00Z');

/**
 * Valor fora do enum, como o banco pode devolver (dado migrado do papel em
 * T10.3, coluna alterada à mão). O cast duplo é a única forma de alcançar o
 * ramo de fallback, e é o mesmo formato de `tipos-rnc.test.ts`.
 */
const TIPO_FORA_DO_ENUM = 'TIPO_QUE_NAO_EXISTE' as unknown as TipoNaoConformidade;

/** RNC sintética recém-aberta; cada caso altera só o que está testando. */
function rnc(dados: Partial<RncDetalhe> = {}): RncDetalhe {
  return {
    id: 'rnc-1',
    numero: '0001/2026',
    ano: 2026,
    sequencial: 1,
    status: StatusRnc.ABERTA,

    // Seção 1 — Emitente
    dataAbertura: ABERTURA,
    dataOcorrido: OCORRIDO,
    tipos: [],
    terceiroEnvolvido: null,
    descricao: 'Peça recebida fora da especificação dimensional.',
    assinadoEmitenteEm: ASSINATURA_EMITENTE,
    emitente: EMITENTE,
    emitenteSetor: { nome: 'Produção' },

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

/** RNC encerrada eficaz — o documento completo, com as três assinaturas. */
function rncCompleta(dados: Partial<RncDetalhe> = {}): RncDetalhe {
  return rnc({
    status: StatusRnc.ENCERRADA_EFICAZ,
    tipos: [TipoNaoConformidade.PRODUTO_SERVICO],

    designadoEm: new Date('2026-07-02T12:00:00Z'),
    disposicoes: [Disposicao.CORRECAO],
    descricaoDisposicao: 'Peça retrabalhada e reinspecionada.',
    dataResolucao: RESOLUCAO,
    assinadoResponsavelEm: ASSINATURA_RESPONSAVEL,
    responsavelId: 'usuario-2',
    responsavel: RESPONSAVEL,
    responsavelSetor: { nome: 'Manutenção' },
    designadoPor: RESPONSAVEL_QUALIDADE,

    dataReinspecao: REINSPECAO,
    solucaoAdequada: true,
    observacoes: 'Nenhuma reincidência em 30 dias.',
    assinadoRgqEm: ASSINATURA_RGQ,
    rgq: RESPONSAVEL_QUALIDADE,

    ...dados,
  });
}

/** A seção de número `numero`, provando que ela existe antes de inspecioná-la. */
function secao(documento: DocumentoFor004, numero: 1 | 2 | 3): SecaoFor004 {
  const encontrada = documento.secoes.find((s) => s.numero === numero);
  if (encontrada === undefined) {
    throw new Error(
      `esperava a seção ${numero} do FOR 004, recebido: ${JSON.stringify(
        documento.secoes.map((s) => s.numero),
      )}`,
    );
  }
  return encontrada;
}

/** O campo de rótulo `rotulo` na seção — lança quando o papel perdeu o campo. */
function campo(secaoDoc: SecaoFor004, rotulo: string): CampoFor004 {
  const encontrado = secaoDoc.campos.find((c) => c.rotulo === rotulo);
  if (encontrado === undefined) {
    throw new Error(
      `esperava o campo "${rotulo}" na seção ${secaoDoc.numero}, recebidos: ${JSON.stringify(
        secaoDoc.campos.map((c) => c.rotulo),
      )}`,
    );
  }
  return encontrado;
}

/** Só os rótulos das caixas efetivamente marcadas. */
function marcados(marcacoes: readonly MarcacaoFor004[]): string[] {
  return marcacoes.filter((m) => m.marcada).map((m) => m.rotulo);
}

/** A frase de seção não preenchida, provando que ela não é vazia. */
function frase(secaoDoc: SecaoFor004): string {
  const texto = secaoDoc.aguardando;
  if (typeof texto !== 'string' || texto.trim() === '') {
    throw new Error(
      `esperava a frase de espera da seção ${secaoDoc.numero}, recebido: ${JSON.stringify(texto)}`,
    );
  }
  return texto;
}

describe('documentoFor004 — estrutura do formulário', () => {
  it('monta as três seções na ordem do FOR 004, com o rodapé "FOR 004 - VER 01"', () => {
    const documento = documentoFor004(rncCompleta());

    // A ordem é a do papel: Emitente → Responsável da Tratativa → Gestão da
    // Qualidade. Um documento com as seções trocadas não é o FOR 004.
    expect(documento.secoes).toHaveLength(SECOES_DO_FOR_004);
    expect(documento.secoes.map((s) => s.numero)).toEqual([1, 2, 3]);

    // Título próprio por seção, e nenhum vazio: é o cabeçalho que o RGQ compara
    // lado a lado com o formulário impresso (T9.3).
    const titulos = documento.secoes.map((s) => s.titulo);
    expect(titulos.every((t) => t.trim().length > 0)).toBe(true);
    expect(new Set(titulos).size).toBe(SECOES_DO_FOR_004);

    // O rodapé identifica a versão do formulário aprovado — é o que o auditor
    // externo procura na folha solta.
    expect(documento.rodape).toBe('FOR 004 - VER 01');
    expect(documento.rodape).toBe(RODAPE_FOR004);

    // O número identifica o documento (§7) e é lido, nunca gerado, pelo PDF.
    expect(documento.numero).toBe('0001/2026');
  });

  it('mantém as quatro caixas de tipo do formulário e marca só as escolhidas', () => {
    const documento = documentoFor004(
      rncCompleta({
        tipos: [
          TipoNaoConformidade.PRODUTO_SERVICO,
          TipoNaoConformidade.RECLAMACAO_CLIENTES,
        ],
      }),
    );
    const emitente = secao(documento, 1);

    // As caixas saem do ENUM (TIPOS_SELECIONAVEIS), na ordem do papel — não da
    // lista marcada na RNC.
    expect(emitente.marcacoes).toHaveLength(CAIXAS_DE_TIPO);
    expect(emitente.marcacoes.map((m) => m.rotulo)).toEqual([
      'Produto/Serviço',
      'Provedores Externos',
      'Reclamação de Clientes',
      'Falha de Processos Internos',
    ]);

    // Exatamente as duas escolhidas, e nenhuma a mais: marcar de menos esconde
    // uma não conformidade registrada; marcar de mais inventa uma.
    expect(marcados(emitente.marcacoes)).toEqual([
      'Produto/Serviço',
      'Reclamação de Clientes',
    ]);

    // O bloco de marcação precisa do título do papel, senão vira uma coluna de
    // quadradinhos sem pergunta.
    expect(emitente.tituloMarcacoes).toBe('Não conformidade identificada');
  });

  it('mantém as cinco caixas de disposição e marca só as escolhidas', () => {
    const documento = documentoFor004(
      rncCompleta({ disposicoes: [Disposicao.CORRECAO, Disposicao.OUTRO] }),
    );
    const tratativa = secao(documento, 2);

    expect(tratativa.marcacoes).toHaveLength(CAIXAS_DE_DISPOSICAO);
    expect(tratativa.marcacoes.map((m) => m.rotulo)).toEqual([
      'Correção da Não Conformidade',
      'Devolução ao Fornecedor',
      'Retorno ou Suspensão dos Serviços',
      'Informação ao Cliente',
      'Outro',
    ]);
    expect(marcados(tratativa.marcacoes)).toEqual([
      'Correção da Não Conformidade',
      'Outro',
    ]);
    expect(tratativa.tituloMarcacoes).toBe('Disposição');
  });

  it('RNC sem nenhum tipo marcado ainda desenha as quatro caixas, todas vazias', () => {
    const documento = documentoFor004(rnc({ tipos: [] }));
    const emitente = secao(documento, 1);

    // O formulário em papel tem as caixas impressas mesmo em branco. Derivar as
    // caixas de `rnc.tipos` faria o PDF sair sem caixa nenhuma — e deixaria de
    // ser o FOR 004.
    expect(emitente.marcacoes).toHaveLength(CAIXAS_DE_TIPO);
    expect(marcados(emitente.marcacoes)).toEqual([]);
    expect(emitente.marcacoes.every((m) => m.marcada === false)).toBe(true);
  });
});

describe('documentoFor004 — seções não preenchidas (T9.2)', () => {
  it('RNC recém-aberta exporta com as seções 2 e 3 não preenchidas e a frase de espera', () => {
    const documento = documentoFor004(
      rnc({ status: StatusRnc.ABERTA, responsavel: null }),
    );

    const tratativa = secao(documento, 2);
    const eficacia = secao(documento, 3);

    // "RNC parcialmente preenchido também exporta": nenhuma guarda de "só
    // exporta se completa" pode nascer — a exportação é de §6 "qualquer" estado.
    expect(tratativa.preenchida).toBe(false);
    expect(frase(tratativa)).toMatch(/aguardando/i);
    expect(frase(tratativa)).toMatch(/designa/i);

    // A seção 3 espera a ETAPA ANTERIOR, não o RGQ: mostrá-la como pendência da
    // Qualidade poria trabalho na fila errada, no papel e na tela.
    expect(eficacia.preenchida).toBe(false);
    expect(frase(eficacia)).toMatch(/aguardando/i);
    expect(frase(eficacia)).toMatch(/tratativa/i);

    // A seção 1 continua preenchida: a abertura só grava depois da assinatura.
    expect(secao(documento, 1).preenchida).toBe(true);
  });

  it('seção não preenchida ainda leva as caixas de marcação do formulário', () => {
    const documento = documentoFor004(rnc({ status: StatusRnc.ABERTA }));
    const tratativa = secao(documento, 2);

    // Esta é a diferença entre "PDF do sistema" e "FOR 004": mesmo a seção que
    // ninguém preencheu sai com as cinco caixas impressas, como no papel.
    expect(tratativa.preenchida).toBe(false);
    expect(tratativa.marcacoes).toHaveLength(CAIXAS_DE_DISPOSICAO);
    expect(marcados(tratativa.marcacoes)).toEqual([]);
  });
});

describe('documentoFor004 — carimbos de assinatura (T9.1)', () => {
  it('seção assinada traz o carimbo com o enunciado padronizado do §4', () => {
    const documento = documentoFor004(
      rncCompleta({
        emitente: EMITENTE,
        assinadoEmitenteEm: ASSINATURA_EMITENTE,
      }),
    );

    // O enunciado é o do escopo §4, literal — o mesmo que a tela mostra, porque
    // sai de `textoAssinatura` + `formatarDataHora`, e não de texto montado à
    // mão. No papel, é ele que ocupa a linha de assinatura manuscrita.
    expect(secao(documento, 1).carimbo).toBe(
      'Assinado eletronicamente por João da Silva (jsilva) — 20/07/2026 14:32',
    );

    // As outras duas assinaturas do §4 usam o mesmo enunciado, com a pessoa que
    // de fato assinou cada seção — trocar um nome aqui seria falsificar carimbo.
    expect(secao(documento, 2).carimbo).toContain('Maria Souza (msouza)');
    expect(secao(documento, 3).carimbo).toContain('Ana Lima (alima)');
  });

  it('seção não assinada não traz carimbo', () => {
    const documento = documentoFor004(
      rnc({
        status: StatusRnc.EM_TRATATIVA,
        responsavelId: 'usuario-2',
        responsavel: RESPONSAVEL,
        responsavelSetor: { nome: 'Manutenção' },
        designadoEm: new Date('2026-07-02T12:00:00Z'),
        assinadoResponsavelEm: null,
      }),
    );

    // Carimbo em seção não assinada seria assinatura em branco: o documento
    // impresso diria que Maria assinou uma tratativa que ela não preencheu.
    expect(secao(documento, 2).carimbo).toBeNull();
    expect(secao(documento, 3).carimbo).toBeNull();

    // E a seção 1, que está assinada, continua trazendo o dela — a ausência é
    // por seção, não do documento inteiro.
    expect(secao(documento, 1).carimbo).not.toBeNull();
  });
});

describe('documentoFor004 — campos', () => {
  it('campo ausente vira travessão, nunca string vazia', () => {
    const documento = documentoFor004(rnc({ terceiroEnvolvido: null }));

    // O campo condicional de §5.4 continua no papel mesmo quando não se aplica:
    // sumir faria a folha parecer um formulário diferente do aprovado.
    const terceiro = campo(secao(documento, 1), 'Cliente / fornecedor envolvido');
    expect(terceiro.valor).toBe('—');
    expect(terceiro.valor).not.toBe('');

    // Vale para toda seção não preenchida, não só para a condicional.
    const dataResolucao = campo(secao(documento, 2), 'Data da resolução');
    expect(dataResolucao.valor).toBe('—');
  });

  it('campo preenchido leva o valor formatado no padrão do sistema', () => {
    const documento = documentoFor004(
      rncCompleta({ terceiroEnvolvido: 'Fornecedor Alfa Ltda.' }),
    );
    const emitente = secao(documento, 1);

    // Datas em dd/mm/aaaa e no fuso de São Paulo — via `lib/format`, nunca
    // `toLocaleDateString` solto. É item do checklist de conferência (T9.3).
    expect(campo(emitente, 'Data de abertura').valor).toBe('01/07/2026');
    expect(campo(emitente, 'Data do ocorrido').valor).toBe('28/06/2026');
    expect(campo(emitente, 'Cliente / fornecedor envolvido').valor).toBe(
      'Fornecedor Alfa Ltda.',
    );
    expect(campo(emitente, 'Emitente').valor).toBe('João da Silva');
    expect(campo(emitente, 'Setor do emitente').valor).toBe('Produção');

    // A resposta de §5.7 é Sim/Não no papel, não `true`/`false`.
    expect(campo(secao(documento, 3), 'A solução foi adequada?').valor).toBe('Sim');
  });
});

describe('documentoFor004 — encerramento', () => {
  it('encerramento ineficaz destaca o nº da RAC', () => {
    const documento = documentoFor004(
      rncCompleta({
        status: StatusRnc.ENCERRADA_INEFICAZ,
        solucaoAdequada: false,
        numeroRacLegado: 'RAC-2026-007',
      }),
    );

    // §5.7 é literal: o nº da RAC aparece "em destaque no detalhe **e no PDF**".
    // É a única ponta que liga esta RNC à ação corretiva de fora do sistema.
    expect(documento.encerramento).not.toBeNull();
    expect(documento.encerramento?.destaque).toEqual({
      rotulo: 'Nº da RAC',
      valor: 'RAC-2026-007',
    });
    expect(documento.encerramento?.titulo).toMatch(/ineficaz/i);
  });

  it('RNC cancelada leva a justificativa para o documento', () => {
    const documento = documentoFor004(
      rnc({
        status: StatusRnc.CANCELADA,
        canceladoEm: new Date('2026-07-15T12:00:00Z'),
        canceladoPor: RESPONSAVEL_QUALIDADE,
        justificativaCancelamento: 'Aberta em duplicidade com a RNC 0002/2026.',
      }),
    );

    // §6 exige justificativa para cancelar, e o documento impresso é onde ela
    // precisa ser lida: não há reabertura nem a quem perguntar (§3).
    expect(documento.encerramento?.destaque?.rotulo).toBe(
      'Justificativa do cancelamento',
    );
    expect(documento.encerramento?.destaque?.valor).toBe(
      'Aberta em duplicidade com a RNC 0002/2026.',
    );
    expect(documento.encerramento?.titulo).toMatch(/cancelada/i);
  });

  it('RNC em aberto não tem faixa de encerramento', () => {
    const documento = documentoFor004(rnc({ status: StatusRnc.EM_TRATATIVA }));

    // `null` é o que faz a faixa NÃO ser desenhada, em vez de sair vazia — uma
    // faixa em branco no papel parece desfecho que ninguém preencheu.
    expect(documento.encerramento).toBeNull();
  });
});

describe('documentoFor004 — dado inesperado do banco', () => {
  it('tipo desconhecido vindo do banco não derruba a montagem', () => {
    const entrada = rnc({ tipos: [TIPO_FORA_DO_ENUM] });

    // Mesma política de `rotuloStatus`/`rotuloTipo`: valor inesperado do banco
    // não pode impedir a exportação de um documento já assinado.
    expect(() => documentoFor004(entrada)).not.toThrow();

    const emitente = secao(documentoFor004(entrada), 1);

    // As quatro caixas do papel continuam lá, e nenhuma delas foi marcada por
    // engano pelo valor desconhecido.
    const canonicas = emitente.marcacoes.slice(0, CAIXAS_DE_TIPO);
    expect(canonicas.map((m) => m.rotulo)).toEqual([
      'Produto/Serviço',
      'Provedores Externos',
      'Reclamação de Clientes',
      'Falha de Processos Internos',
    ]);
    expect(marcados(canonicas)).toEqual([]);

    // E o valor registrado não SOME do documento: descartá-lo faria o FOR 004
    // impresso omitir uma não conformidade que está gravada na RNC. Ele entra
    // com o rótulo neutro de fallback, marcado.
    const desconhecidas = marcados(emitente.marcacoes);
    expect(desconhecidas).toHaveLength(1);
    expect(desconhecidas[0]).toMatch(/desconhecid/i);
  });
});

describe('nomeArquivoFor004', () => {
  it('nomeArquivoFor004 troca a barra do número por hífen', () => {
    const nome = nomeArquivoFor004('0001/2026');

    // `/` é separador de caminho e, num `Content-Disposition`, produz nome
    // quebrado. O número da RNC (§7) precisa continuar legível no arquivo.
    expect(nome).toBe('RNC-0001-2026.pdf');
    expect(nome).not.toContain('/');
  });

  it('nomeArquivoFor004 recusa caracteres fora do padrão do número', () => {
    const nome = nomeArquivoFor004('0001/2026"; rm -rf');

    // O número vem do banco, mas o cabeçalho HTTP não perdoa aspas: uma aspa
    // fecha o `filename="..."` antes da hora e o resto vira lixo de cabeçalho.
    expect(nome).toMatch(/^RNC-[A-Za-z0-9-]+\.pdf$/);
    expect(nome).not.toContain('"');
    expect(nome).not.toContain(';');
    expect(nome).not.toContain(' ');

    // O que era legítimo no número sobrevive à sanitização — senão o arquivo
    // deixaria de identificar a RNC.
    expect(nome).toContain('0001-2026');
  });

  it('nomeArquivoFor004 sempre devolve um nome utilizável, mesmo sem número', () => {
    const vazio = nomeArquivoFor004('');
    const soLixo = nomeArquivoFor004('///');

    // Um `filename=""` faz o navegador salvar como "download" sem extensão. Um
    // nome degradado ainda é melhor que um cabeçalho inválido.
    expect(vazio).toMatch(/^[A-Za-z0-9-]+\.pdf$/);
    expect(soLixo).toMatch(/^[A-Za-z0-9-]+\.pdf$/);
    expect(vazio.endsWith('.pdf')).toBe(true);
  });
});
