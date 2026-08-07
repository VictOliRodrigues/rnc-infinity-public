import { describe, it, expect } from 'vitest';

import { Disposicao } from '../../src/enums';
import {
  MAX_DESCRICAO_DISPOSICAO,
  criarTratativaSchema,
  designacaoSchema,
  exigeDisposicaoOutro,
  type EntradaDesignacao,
  type EntradaTratativa,
} from '../../src/schemas/tratativa';

/**
 * Testes TDD dos schemas da tratativa do FOR 004 (@rnc/core,
 * src/schemas/tratativa) — E6 · T6.1 a T6.4, casos 1 a 17 do plano.
 *
 * Escopo §5.6: disposição em **múltipla marcação** (5 opções, com "Outro" +
 * campo de texto), descrição detalhada obrigatória e data da resolução
 * selecionável. §5.5: a designação é um modal simples — **pessoa responsável** e
 * setor, nada mais.
 *
 * Como em `abertura.test.ts`, o módulo exporta uma **fábrica**
 * (`criarTratativaSchema(hojeIso)`) e não um schema pronto: a regra "data da
 * resolução não futura" precisa saber que dia é hoje, e o core não lê relógio. A
 * data de referência é injetada e fixa nestes casos, o que os torna
 * independentes do dia em que a suíte roda.
 *
 * Três decisões ficam presas aqui:
 *
 * - **`disposicaoOutro` é condicional nos dois sentidos** (casos 3 e 5), como o
 *   `terceiroEnvolvido` da abertura: obrigatório quando a marcação inclui
 *   `OUTRO` e **descartado** quando não inclui. A tela esconde o campo, mas o
 *   texto digitado antes continua no estado do formulário — gravá-lo poria no
 *   FOR 004 impresso uma disposição "Outro" que ninguém marcou.
 * - **A condicional é definida uma vez**, em `exigeDisposicaoOutro` (caso 13), e
 *   a UI consome a MESMA função para decidir se mostra o campo. Duplicar a regra
 *   produziria campo obrigatório invisível (ou o contrário).
 * - **`designacaoSchema` não tem `designadoPorId` nem `status`** (caso 17): os
 *   dois vêm do servidor, e o `strip` do `z.object` é o que impede a versão
 *   forjada de chegar ao `data` do Prisma.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

/** Data de referência fixa: "hoje" para todos os casos deste arquivo. */
const HOJE = '2026-07-21';

const schema = criarTratativaSchema(HOJE);

/** Tratativa mínima e válida — cada caso altera só o que está testando. */
const TRATATIVA_VALIDA = {
  disposicoes: [Disposicao.CORRECAO],
  descricaoDisposicao: 'Peça retrabalhada e reinspecionada.',
  dataResolucao: '2026-07-20',
};

/** Designação mínima e válida (§5.5). */
const DESIGNACAO_VALIDA = {
  rncId: 'r1',
  responsavelId: 'u1',
  responsavelSetorId: 's1',
};

/**
 * Forma estrutural de um `safeParse`, para os helpers servirem aos dois schemas
 * deste arquivo sem um par de funções para cada um.
 */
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

describe('criarTratativaSchema — disposições', () => {
  it('aceita a tratativa completa com uma disposição marcada', () => {
    const resultado = schema.safeParse(TRATATIVA_VALIDA);

    // O objeto inteiro, não só `success`: é o que prova que a normalização não
    // perdeu nem inventou campo no caminho.
    expect(dadosDe<EntradaTratativa>(resultado)).toEqual({
      disposicoes: [Disposicao.CORRECAO],
      descricaoDisposicao: 'Peça retrabalhada e reinspecionada.',
      dataResolucao: '2026-07-20',
    });
  });

  it('recusa quando nenhuma disposição é marcada', () => {
    const resultado = schema.safeParse({ ...TRATATIVA_VALIDA, disposicoes: [] });

    // §5.6: a disposição é o conteúdo da seção 2. Sem nenhuma marcada, a
    // tratativa assinada não diria o que foi feito com o produto.
    expect(pathsDeErro(resultado)).toContain('disposicoes');
  });

  it('exige o texto quando "Outro" está marcado', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      disposicoes: [Disposicao.OUTRO],
      disposicaoOutro: undefined,
    });

    // O path é `disposicaoOutro`, e não `disposicoes`: é ele que põe a mensagem
    // embaixo do campo de texto que a pessoa precisa preencher.
    expect(pathsDeErro(resultado)).toContain('disposicaoOutro');
  });

  it('aceita "Outro" com o texto informado', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      disposicoes: [Disposicao.OUTRO],
      disposicaoOutro: 'Reprocessamento no fornecedor',
    });

    const dados = dadosDe<EntradaTratativa>(resultado);
    expect(dados.disposicoes).toEqual([Disposicao.OUTRO]);
    // O texto é preservado: descartá-lo aqui apagaria justamente a única
    // informação que "Outro" carrega.
    expect(dados.disposicaoOutro).toBe('Reprocessamento no fornecedor');
  });

  it('descarta o texto de "Outro" quando a marcação não o inclui', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      disposicoes: [Disposicao.CORRECAO],
      disposicaoOutro: 'resíduo do campo escondido',
    });

    // A tela some com o campo quando `OUTRO` é desmarcado, mas o valor digitado
    // antes continua no estado do formulário. Gravá-lo poria no FOR 004 uma
    // disposição "Outro" que ninguém marcou.
    expect(dadosDe<EntradaTratativa>(resultado).disposicaoOutro).toBeUndefined();
  });

  it('remove disposições repetidas', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      disposicoes: [
        Disposicao.CORRECAO,
        Disposicao.CORRECAO,
        Disposicao.INFORMACAO_CLIENTE,
      ],
    });

    // A tela não consegue marcar a mesma caixa duas vezes, mas uma chamada
    // direta da action consegue — e o campo `disposicoes[]` do Prisma gravaria o
    // repetido, que apareceria duplicado no FOR 004 impresso.
    expect(dadosDe<EntradaTratativa>(resultado).disposicoes).toEqual([
      Disposicao.CORRECAO,
      Disposicao.INFORMACAO_CLIENTE,
    ]);
  });

  it('recusa disposição fora do enum', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      disposicoes: ['DEVOLUCAO'],
    });

    // `DEVOLUCAO` é quase o nome de um membro real (`DEVOLUCAO_FORNECEDOR`), que
    // é o formato de erro mais provável numa chamada direta. Um valor
    // desconhecido gravaria no banco algo que nenhuma tela sabe rotular e que o
    // enum do Prisma recusaria na escrita.
    expect(pathsDeErro(resultado).some((path) => path.startsWith('disposicoes'))).toBe(
      true,
    );
  });
});

describe('criarTratativaSchema — descrição da disposição', () => {
  it('recusa descrição da disposição só com espaços', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      descricaoDisposicao: '   ',
    });

    // Espaço em branco satisfaria um `min(1)` cru e fecharia a seção 2 com uma
    // descrição "preenchida" que não descreve nada — assinada eletronicamente.
    expect(pathsDeErro(resultado)).toContain('descricaoDisposicao');
  });

  it('recusa descrição acima do limite', () => {
    // O limite é exportado para a UI poder mostrar o contador; fixá-lo aqui
    // impede que alguém "conserte" o teste elevando a constante.
    expect(MAX_DESCRICAO_DISPOSICAO).toBe(5000);

    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      descricaoDisposicao: 'x'.repeat(5001),
    });

    expect(pathsDeErro(resultado)).toContain('descricaoDisposicao');
  });
});

describe('criarTratativaSchema — data da resolução', () => {
  it('recusa data da resolução futura', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      dataResolucao: '2026-07-22',
    });

    // Premissa assumida do plano: o responsável assina que a disposição **foi
    // executada**. Uma data futura mandaria para a reinspeção do RGQ algo que
    // ainda não aconteceu.
    expect(pathsDeErro(resultado)).toContain('dataResolucao');
  });

  it('aceita data da resolução igual a hoje', () => {
    const resultado = schema.safeParse({ ...TRATATIVA_VALIDA, dataResolucao: HOJE });

    // O limite é INCLUSIVO: resolver e enviar no mesmo dia é o caso comum. Um
    // `<` no lugar de `<=` inviabilizaria o uso.
    expect(dadosDe<EntradaTratativa>(resultado).dataResolucao).toBe(HOJE);
  });

  it('recusa data que não existe no calendário', () => {
    const resultado = schema.safeParse({
      ...TRATATIVA_VALIDA,
      dataResolucao: '2026-02-31',
    });

    // Formato e calendário são verificações separadas: `2026-02-31` casa com
    // `AAAA-MM-DD` e mesmo assim não existe. Sem `ehDataIso`, viraria 03/03 na
    // conversão para instante.
    expect(pathsDeErro(resultado)).toContain('dataResolucao');
  });
});

describe('exigeDisposicaoOutro', () => {
  it('decide a condicional uma vez só', () => {
    // A condicional de §5.6 é definida UMA vez e consumida pelos dois lados: a
    // tela decide se mostra o campo, o schema decide se o exige. Se
    // divergissem, apareceria campo obrigatório invisível (ou o contrário).
    expect(exigeDisposicaoOutro([Disposicao.OUTRO])).toBe(true);
    expect(
      exigeDisposicaoOutro([Disposicao.CORRECAO, Disposicao.INFORMACAO_CLIENTE]),
    ).toBe(false);

    // `OUTRO` acompanhado continua exigindo: a marcação é múltipla, e o campo
    // pertence a UMA das caixas, não ao conjunto.
    expect(exigeDisposicaoOutro([Disposicao.CORRECAO, Disposicao.OUTRO])).toBe(true);

    // Lista vazia não exige nada (a obrigatoriedade de marcar ao menos uma
    // disposição é do schema, não desta função).
    expect(exigeDisposicaoOutro([])).toBe(false);
  });
});

describe('designacaoSchema', () => {
  it('aceita responsável e setor informados', () => {
    const resultado = designacaoSchema.safeParse(DESIGNACAO_VALIDA);

    expect(dadosDe<EntradaDesignacao>(resultado)).toEqual(DESIGNACAO_VALIDA);
  });

  it('recusa responsável em branco', () => {
    const resultado = designacaoSchema.safeParse({
      ...DESIGNACAO_VALIDA,
      responsavelId: '  ',
    });

    // §5.5: designar é escolher a **pessoa**. Sem responsável, a RNC iria para
    // `EM_TRATATIVA` sem entrar na pendência de ninguém — e sumiria da fila do
    // RGQ, que só lista `ABERTA` sem responsável.
    expect(pathsDeErro(resultado)).toContain('responsavelId');
  });

  it('recusa setor em branco', () => {
    const resultado = designacaoSchema.safeParse({
      ...DESIGNACAO_VALIDA,
      responsavelSetorId: '',
    });

    // O setor do responsável é coluna da lista (§5.2) e do FOR 004 impresso, e
    // alimenta a visibilidade do líder de setor.
    expect(pathsDeErro(resultado)).toContain('responsavelSetorId');
  });

  it('descarta chave desconhecida vinda do cliente', () => {
    const resultado = designacaoSchema.safeParse({
      ...DESIGNACAO_VALIDA,
      status: 'ENCERRADA_EFICAZ',
      designadoPorId: 'u-forjado',
    });

    const dados = dadosDe<EntradaDesignacao>(resultado);

    // Server action é endpoint HTTP: qualquer um posta o que quiser. O `strip`
    // do `z.object` é o que impede um `status` forjado (encerrar RNC alheia sem
    // passar por verificação nenhuma) e um `designadoPorId` forjado (atribuir a
    // designação a outra pessoa) de chegarem ao `data` do Prisma.
    expect(Object.keys(dados).sort()).toEqual([
      'responsavelId',
      'responsavelSetorId',
      'rncId',
    ]);
  });
});
