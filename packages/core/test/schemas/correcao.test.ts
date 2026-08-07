import { describe, it, expect } from 'vitest';

import {
  MAX_JUSTIFICATIVA_CORRECAO,
  camposCorrigiveis,
  criarCorrecaoSchema,
  type EntradaCorrecao,
} from '../../src/schemas/correcao';

/**
 * Testes TDD do schema da correção pós-assinatura (@rnc/core,
 * src/schemas/correcao) — E8 · T8.3.
 *
 * Escopo §3 fixa a regra transversal: *"campo assinado não é mais editável.
 * Correção depois da assinatura só pelo RGQ, com justificativa obrigatória e
 * registro no log de auditoria."* §6 põe a linha na matriz de permissões:
 * *"Editar após assinatura | RGQ (com justificativa, gera log) | qualquer"* — a
 * única cujo estado exigido é literalmente **qualquer**, encerrados inclusive.
 *
 * Como a abertura, a tratativa e a verificação, é uma **fábrica**
 * (`criarCorrecaoSchema(hojeIso)`): as regras de "data não futura" continuam
 * valendo na correção e precisam saber que dia é hoje — e o core não lê relógio.
 *
 * Quatro decisões ficam presas aqui:
 *
 * - **Justificativa obrigatória** (§6). É ela — e não uma senha — que protege o
 *   ato: §4 lista três assinaturas (abertura, tratativa e verificação), e
 *   corrigir não é nenhuma delas. Mesma decisão já tomada no cancelamento (E7).
 * - **Todo campo de conteúdo é opcional.** A correção conserta o que estiver
 *   errado, um campo ou onze; exigir o documento inteiro obrigaria o RGQ a
 *   reenviar seções que ele não quer tocar — e cada reenvio viraria "alteração"
 *   no log se o valor divergisse por um espaço.
 * - **As condicionais do escopo são REUSADAS, não reescritas.**
 *   `exigeTerceiroEnvolvido` (§5.4) e `exigeDisposicaoOutro` (§5.6) são as
 *   mesmas funções da abertura e da tratativa: tirar "Provedores Externos" da
 *   marcação e deixar o cliente preenchido é recusado pelo mesmo predicado que
 *   recusa na abertura.
 * - **`camposCorrigiveis` olha a ASSINATURA, não o status.** Não há o que
 *   corrigir onde ninguém assinou — isso é o fluxo normal. E `solucaoAdequada`,
 *   `status` e os três carimbos **nunca** entram na lista: correção conserta
 *   registro, não decisão (decisão 4 do plano).
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

/** Data de referência fixa: "hoje" para todos os casos deste arquivo. */
const HOJE = '2026-07-21';
const ONTEM = '2026-07-20';
const AMANHA = '2026-07-22';

const schema = criarCorrecaoSchema(HOJE);

/** Correção mínima e válida — cada caso altera só o que está testando. */
const CORRECAO_VALIDA = {
  rncId: 'rnc-1',
  justificativa: 'Erro de digitação na descrição.',
  descricao: 'texto novo',
};

/** Forma estrutural de um `safeParse`, para os helpers não dependerem do Zod. */
type Analise = {
  success: boolean;
  data?: unknown;
  error?: {
    issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string }>;
  };
};

/** Paths dos erros de um `safeParse` que falhou (prova a falha de quebra). */
function pathsDeErro(resultado: Analise): string[] {
  if (resultado.success) {
    throw new Error(
      `esperava falha de validação, mas passou: ${JSON.stringify(resultado.data)}`,
    );
  }

  const issues = resultado.error?.issues ?? [];
  if (issues.length === 0) {
    throw new Error('esperava ao menos um erro de validação, e não houve nenhum');
  }

  return issues.map((issue) => issue.path.join('.'));
}

/** Dados de um `safeParse` que passou (prova o sucesso de quebra). */
function dadosDe<T>(resultado: Analise): T {
  if (!resultado.success) {
    throw new Error(
      `esperava sucesso, mas falhou: ${JSON.stringify(resultado.error?.issues)}`,
    );
  }
  return resultado.data as T;
}

/** Uma RNC como `camposCorrigiveis` a enxerga — só os carimbos e o desfecho. */
function rnc(dados: {
  assinadoEmitenteEm?: Date | null;
  assinadoResponsavelEm?: Date | null;
  assinadoRgqEm?: Date | null;
  solucaoAdequada?: boolean | null;
}) {
  return {
    assinadoEmitenteEm: dados.assinadoEmitenteEm ?? null,
    assinadoResponsavelEm: dados.assinadoResponsavelEm ?? null,
    assinadoRgqEm: dados.assinadoRgqEm ?? null,
    solucaoAdequada: dados.solucaoAdequada ?? null,
  };
}

const ASSINADO = new Date('2026-07-20T15:00:00Z');

describe('criarCorrecaoSchema — justificativa', () => {
  it('aceita correção de descrição com justificativa', () => {
    const resultado = schema.safeParse(CORRECAO_VALIDA);

    const dados = dadosDe<EntradaCorrecao>(resultado);
    expect(dados.rncId).toBe('rnc-1');
    expect(dados.justificativa).toBe('Erro de digitação na descrição.');
    expect(dados.descricao).toBe('texto novo');
  });

  it('recusa justificativa vazia', () => {
    const resultado = schema.safeParse({ ...CORRECAO_VALIDA, justificativa: '   ' });

    // Espaço em branco satisfaria um `min(1)` cru. §6 exige justificativa, e uma
    // justificativa que não diz nada não é justificativa — a correção altera um
    // documento **assinado**, e o log é a única explicação que sobra.
    expect(pathsDeErro(resultado)).toContain('justificativa');
  });

  it('recusa justificativa acima do limite', () => {
    const resultado = schema.safeParse({
      ...CORRECAO_VALIDA,
      justificativa: 'x'.repeat(MAX_JUSTIFICATIVA_CORRECAO + 1),
    });

    expect(pathsDeErro(resultado)).toContain('justificativa');

    // Âncora de não vacuidade: exatamente no limite passa. Um teto de zero faria
    // o caso acima ficar verde recusando qualquer texto.
    const noLimite = schema.safeParse({
      ...CORRECAO_VALIDA,
      justificativa: 'x'.repeat(MAX_JUSTIFICATIVA_CORRECAO),
    });
    expect(dadosDe<EntradaCorrecao>(noLimite).justificativa).toHaveLength(
      MAX_JUSTIFICATIVA_CORRECAO,
    );
  });

  it('recusa correção sem RNC identificada', () => {
    const resultado = schema.safeParse({ ...CORRECAO_VALIDA, rncId: '  ' });

    // Sem `rncId` o `where` do `updateMany` perde a única condição que
    // identifica a linha — e escrita condicional sem id é escrita em massa.
    expect(pathsDeErro(resultado)).toContain('rncId');
  });
});

describe('criarCorrecaoSchema — as regras do escopo continuam valendo', () => {
  it('recusa data do ocorrido futura', () => {
    const resultado = schema.safeParse({
      rncId: 'rnc-1',
      justificativa: 'Data lançada errada.',
      dataOcorrido: AMANHA,
    });

    // §5.4 vale igual na correção: corrigir não pode ser a porta por onde entra
    // o que a abertura recusa. `AMANHA > HOJE` é o que torna o caso não vacuoso.
    expect(AMANHA > HOJE).toBe(true);
    expect(pathsDeErro(resultado)).toContain('dataOcorrido');
  });

  it('aceita data do ocorrido anterior a hoje', () => {
    const resultado = schema.safeParse({
      rncId: 'rnc-1',
      justificativa: 'Data lançada errada.',
      dataOcorrido: ONTEM,
    });

    // Par obrigatório: um schema que recusasse toda data passaria no caso acima.
    expect(dadosDe<EntradaCorrecao>(resultado).dataOcorrido).toBe(ONTEM);
  });

  it('recusa data inexistente no calendário', () => {
    const resultado = schema.safeParse({
      rncId: 'rnc-1',
      justificativa: 'Data lançada errada.',
      dataOcorrido: '2026-02-31',
    });

    // Casa com o formato e mesmo assim não existe — a verificação de calendário
    // é separada da de "não futura" de propósito.
    expect(pathsDeErro(resultado)).toContain('dataOcorrido');
  });

  it('exige cliente/fornecedor quando os tipos passam a exigi-lo', () => {
    const resultado = schema.safeParse({
      rncId: 'rnc-1',
      justificativa: 'Tipo marcado errado na abertura.',
      tipos: ['PROVEDORES_EXTERNOS'],
    });

    // A condicional de §5.4 é a MESMA função da abertura (`exigeTerceiroEnvolvido`).
    // Corrigir o tipo para "Provedores Externos" sem informar quem é o terceiro
    // deixaria a RNC impossível de tratar — que é a razão da regra existir.
    expect(pathsDeErro(resultado)).toContain('terceiroEnvolvido');
  });

  it('descarta cliente/fornecedor quando nenhum tipo o exige', () => {
    const resultado = schema.safeParse({
      rncId: 'rnc-1',
      justificativa: 'Tipo marcado errado na abertura.',
      tipos: ['PRODUTO_SERVICO'],
      terceiroEnvolvido: 'ACME',
    });

    const dados = dadosDe<EntradaCorrecao>(resultado);

    // Resíduo de campo escondido não vira conteúdo: a tela esconde o campo ao
    // desmarcar o tipo, mas o texto continua no estado do formulário — e gravá-lo
    // poria um fornecedor no FOR 004 de uma não conformidade que não envolve
    // terceiro.
    expect(dados.tipos).toEqual(['PRODUTO_SERVICO']);
    expect(dados.terceiroEnvolvido).toBeUndefined();
  });

  it('exige o texto de "Outro" quando a disposição o inclui', () => {
    const resultado = schema.safeParse({
      rncId: 'rnc-1',
      justificativa: 'Disposição marcada errada.',
      disposicoes: ['OUTRO'],
    });

    // Mesma reutilização, do lado da seção 2: `exigeDisposicaoOutro` (§5.6).
    expect(pathsDeErro(resultado)).toContain('disposicaoOutro');
  });

  it('descarta o texto de "Outro" quando a disposição não o inclui', () => {
    const resultado = schema.safeParse({
      rncId: 'rnc-1',
      justificativa: 'Disposição marcada errada.',
      disposicoes: ['CORRECAO'],
      disposicaoOutro: 'sobra do formulário',
    });

    expect(dadosDe<EntradaCorrecao>(resultado).disposicaoOutro).toBeUndefined();
  });

  it('descarta campos não declarados', () => {
    const resultado = schema.safeParse({
      ...CORRECAO_VALIDA,
      status: 'ABERTA',
      assinadoRgqEm: '2026-07-21T12:00:00.000Z',
      emitenteId: 'u-forjado',
    });

    const dados = dadosDe<Record<string, unknown>>(resultado);

    // O `strip` do `z.object` é o que impede a versão forjada de chegar ao
    // `data` do Prisma por chamada direta da action. `status` reaberto seria
    // reabertura pela porta dos fundos (§3); um carimbo reescrito seria
    // falsificação de assinatura eletrônica (§4).
    expect(dados.status).toBeUndefined();
    expect(dados.assinadoRgqEm).toBeUndefined();
    expect(dados.emitenteId).toBeUndefined();

    // Prova de que a asserção acima não é vacuosa: o que foi declarado passou.
    expect(dados.descricao).toBe('texto novo');
  });
});

describe('camposCorrigiveis — o que a assinatura já fechou', () => {
  it('lista só a seção 1 quando só o emitente assinou', () => {
    const campos = camposCorrigiveis(rnc({ assinadoEmitenteEm: ASSINADO }));

    // Não há o que corrigir onde ninguém assinou: a seção 2 em branco de uma RNC
    // `ABERTA` é o **fluxo normal**, e é o responsável designado quem a preenche.
    expect(campos).toEqual(['dataOcorrido', 'tipos', 'terceiroEnvolvido', 'descricao']);
  });

  it('não lista nada enquanto nenhuma seção foi assinada', () => {
    // Caso teórico (a abertura só grava depois de assinar), mas é o que impede
    // a lista de nascer com a seção 1 fixa por conveniência.
    expect(camposCorrigiveis(rnc({}))).toEqual([]);
  });

  it('inclui as três seções na RNC encerrada', () => {
    const campos = camposCorrigiveis(
      rnc({
        assinadoEmitenteEm: ASSINADO,
        assinadoResponsavelEm: ASSINADO,
        assinadoRgqEm: ASSINADO,
        solucaoAdequada: false,
      }),
    );

    // 4 + 4 + 2 = 10 (§8 · T11.3: `numeroRacLegado` saiu da seção 3). É na RNC
    // encerrada que a correção importa: não há mais nenhum outro caminho de
    // escrita, e um erro de digitação seria eterno (§6 — o estado exigido para
    // editar após assinatura é literalmente "qualquer").
    expect(campos).toHaveLength(10);
    expect(campos).toContain('dataReinspecao');
    expect(campos).toContain('observacoes');
    expect(campos).toContain('descricaoDisposicao');
    expect(campos).toContain('descricao');
  });

  it('não lista mais o nº da RAC, seja eficaz ou ineficaz (§8 · T11.3)', () => {
    // A verificação não coleta mais o número, que virou vínculo real
    // (`Rac.rncOrigemId`). `numeroRacLegado` é somente-leitura legado — nunca
    // corrigível —, e a seção 3 é a mesma independentemente de `solucaoAdequada`.
    for (const solucaoAdequada of [true, false]) {
      const campos = camposCorrigiveis(
        rnc({
          assinadoEmitenteEm: ASSINADO,
          assinadoResponsavelEm: ASSINADO,
          assinadoRgqEm: ASSINADO,
          solucaoAdequada,
        }),
      );

      expect(campos).not.toContain('numeroRacLegado');
      expect(campos).toHaveLength(10);
    }
  });

  it('nunca inclui solução adequada, status ou assinatura', () => {
    const campos: readonly string[] = camposCorrigiveis(
      rnc({
        assinadoEmitenteEm: ASSINADO,
        assinadoResponsavelEm: ASSINADO,
        assinadoRgqEm: ASSINADO,
        solucaoAdequada: false,
      }),
    );

    // Decisão 4 do plano: trocar a resposta de "a solução foi adequada?" mudaria
    // o desfecho gravado (`ENCERRADA_EFICAZ` ↔ `ENCERRADA_INEFICAZ`) e seria
    // reabertura pela porta dos fundos (§3). Reescrever carimbo é falsificar
    // assinatura (§4). Trocar responsável é **redesignação**, que tem fluxo
    // próprio (T6.2).
    for (const proibido of [
      'solucaoAdequada',
      'status',
      'numero',
      'ano',
      'sequencial',
      'dataAbertura',
      'criadoEm',
      'assinadoEmitenteEm',
      'assinadoResponsavelEm',
      'assinadoRgqEm',
      'emitenteId',
      'responsavelId',
      'rgqId',
      'designadoPorId',
      'canceladoPorId',
      'canceladoEm',
      'justificativaCancelamento',
    ]) {
      expect(campos).not.toContain(proibido);
    }

    // Prova de que a varredura acima não é vacuosa: a lista existe e é a maior
    // possível — o contexto mais permissivo que o sistema tem. São 10 desde o §8
    // (T11.3), que tirou `numeroRacLegado` da seção 3 — ver os testes acima.
    expect(campos).toHaveLength(10);
  });

  it('todo campo corrigível é aceito pelo schema', () => {
    // A ligação entre as duas metades de T8.3: `camposCorrigiveis` diz **o que**
    // pode ser corrigido, o schema diz **como**. Um campo listado que o schema
    // descartasse produziria uma correção que a tela oferece e o servidor
    // silenciosamente ignora.
    const campos = camposCorrigiveis(
      rnc({
        assinadoEmitenteEm: ASSINADO,
        assinadoResponsavelEm: ASSINADO,
        assinadoRgqEm: ASSINADO,
        solucaoAdequada: false,
      }),
    );

    const entradaCompleta: Record<string, unknown> = {
      rncId: 'rnc-1',
      justificativa: 'Revisão do documento junto ao emitente.',
      dataOcorrido: ONTEM,
      tipos: ['PROVEDORES_EXTERNOS'],
      terceiroEnvolvido: 'ACME Ltda.',
      descricao: 'descrição corrigida',
      disposicoes: ['OUTRO'],
      disposicaoOutro: 'tratamento negociado com o cliente',
      descricaoDisposicao: 'disposição corrigida',
      dataResolucao: ONTEM,
      dataReinspecao: ONTEM,
      observacoes: 'observações corrigidas',
    };

    const dados = dadosDe<Record<string, unknown>>(schema.safeParse(entradaCompleta));

    // 10 campos corrigíveis desde §8 (T11.3) — `numeroRacLegado` saiu.
    expect(campos).toHaveLength(10);
    for (const campo of campos) {
      expect(dados[campo]).toBeDefined();
    }
  });
});
