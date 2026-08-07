import { describe, it, expect } from 'vitest';

import { TipoNaoConformidade } from '../../src/enums';
import {
  TIPOS_QUE_EXIGEM_TERCEIRO,
  criarAberturaSchema,
  exigeTerceiroEnvolvido,
} from '../../src/schemas/abertura';

/**
 * Testes TDD do schema da abertura do FOR 004 (@rnc/core, src/schemas/abertura)
 * — E4 · T4.2 e T4.3.
 *
 * Escopo §5.4: data do ocorrido **nunca futura nem posterior à abertura**; tipo
 * de não conformidade em **múltipla escolha** (ao menos um); cliente/fornecedor
 * **aparece e vira obrigatório** quando marcado `PROVEDORES_EXTERNOS` ou
 * `RECLAMACAO_CLIENTES`; descrição longa obrigatória.
 *
 * O módulo exporta uma **fábrica**, `criarAberturaSchema(hojeIso)`, e não um
 * schema pronto: um schema constante teria de ler o relógio no momento da
 * definição, e o core não lê relógio. A data de referência é injetada — nos
 * testes ela é fixa (`HOJE`), o que torna os casos independentes do dia em que
 * a suíte roda.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

/** Data de referência fixa: "hoje" para todos os casos deste arquivo. */
const HOJE = '2026-07-21';

const schema = criarAberturaSchema(HOJE);

/** Abertura mínima e válida — cada caso altera só o que está testando. */
const ABERTURA_VALIDA = {
  dataOcorrido: '2026-07-20',
  tipos: [TipoNaoConformidade.PRODUTO_SERVICO],
  descricao: 'A peça saiu da linha com a solda fora da especificação.',
};

/** Paths dos erros de um `safeParse` que falhou (prova a falha de quebra). */
function pathsDeErro(resultado: ReturnType<typeof schema.safeParse>): string[] {
  if (resultado.success) {
    throw new Error(
      `esperava falha de validação, mas passou: ${JSON.stringify(resultado.data)}`,
    );
  }
  return resultado.error.issues.map((issue) => issue.path.join('.'));
}

/** Dados de um `safeParse` que passou (prova o sucesso de quebra). */
function dadosDe(resultado: ReturnType<typeof schema.safeParse>) {
  if (!resultado.success) {
    throw new Error(
      `esperava sucesso, mas falhou: ${JSON.stringify(resultado.error.issues)}`,
    );
  }
  return resultado.data;
}

describe('criarAberturaSchema — data do ocorrido', () => {
  it('aceita uma abertura completa e válida', () => {
    const resultado = schema.safeParse(ABERTURA_VALIDA);

    expect(resultado.success).toBe(true);
  });

  it('aceita a data do ocorrido igual à data de hoje', () => {
    // O limite é INCLUSIVO: o caso mais comum no chão de fábrica é abrir a RNC
    // no mesmo dia do ocorrido. Um `<` no lugar de `<=` inviabilizaria o uso.
    const resultado = schema.safeParse({ ...ABERTURA_VALIDA, dataOcorrido: HOJE });

    expect(resultado.success).toBe(true);
  });

  it('recusa data do ocorrido futura', () => {
    const resultado = schema.safeParse({ ...ABERTURA_VALIDA, dataOcorrido: '2026-07-22' });

    expect(pathsDeErro(resultado)).toContain('dataOcorrido');
  });

  it('recusa data do ocorrido que não existe no calendário', () => {
    const resultado = schema.safeParse({ ...ABERTURA_VALIDA, dataOcorrido: '2026-02-31' });

    expect(pathsDeErro(resultado)).toContain('dataOcorrido');
  });
});

describe('criarAberturaSchema — tipos de não conformidade', () => {
  it('recusa abertura sem nenhum tipo marcado', () => {
    const resultado = schema.safeParse({ ...ABERTURA_VALIDA, tipos: [] });

    expect(pathsDeErro(resultado)).toContain('tipos');
  });

  it('recusa tipo fora do enum', () => {
    const resultado = schema.safeParse({ ...ABERTURA_VALIDA, tipos: ['OUTRA_COISA'] });

    // Um tipo desconhecido gravaria no banco um valor que nenhuma tela sabe
    // rotular e que o enum do Prisma recusaria na escrita.
    expect(pathsDeErro(resultado).some((path) => path.startsWith('tipos'))).toBe(true);
  });

  it('remove tipos repetidos vindos de chamada direta', () => {
    const resultado = schema.safeParse({
      ...ABERTURA_VALIDA,
      tipos: [TipoNaoConformidade.PRODUTO_SERVICO, TipoNaoConformidade.PRODUTO_SERVICO],
    });

    // A tela não consegue marcar a mesma caixa duas vezes, mas uma chamada
    // direta da action consegue — e o campo `tipos[]` do Prisma gravaria o
    // duplicado, que apareceria repetido no FOR 004 impresso.
    expect(dadosDe(resultado).tipos).toEqual([TipoNaoConformidade.PRODUTO_SERVICO]);
  });
});

describe('criarAberturaSchema — cliente/fornecedor condicional', () => {
  it('exige cliente/fornecedor quando marca Provedores Externos', () => {
    const resultado = schema.safeParse({
      ...ABERTURA_VALIDA,
      tipos: [TipoNaoConformidade.PROVEDORES_EXTERNOS],
    });

    expect(pathsDeErro(resultado)).toContain('terceiroEnvolvido');
  });

  it('exige cliente/fornecedor quando marca Reclamação de Clientes', () => {
    const resultado = schema.safeParse({
      ...ABERTURA_VALIDA,
      tipos: [TipoNaoConformidade.RECLAMACAO_CLIENTES],
    });

    expect(pathsDeErro(resultado)).toContain('terceiroEnvolvido');
  });

  it('recusa cliente/fornecedor só com espaços quando é exigido', () => {
    const resultado = schema.safeParse({
      ...ABERTURA_VALIDA,
      tipos: [TipoNaoConformidade.PROVEDORES_EXTERNOS],
      terceiroEnvolvido: '   ',
    });

    // Espaço em branco satisfaria um `min(1)` cru e gravaria um fornecedor
    // "preenchido" que não identifica ninguém.
    expect(pathsDeErro(resultado)).toContain('terceiroEnvolvido');
  });

  it('aceita quando o tipo exigente vem acompanhado de outro e o terceiro está preenchido', () => {
    const resultado = schema.safeParse({
      ...ABERTURA_VALIDA,
      tipos: [
        TipoNaoConformidade.PRODUTO_SERVICO,
        TipoNaoConformidade.PROVEDORES_EXTERNOS,
      ],
      terceiroEnvolvido: 'Fundição Alfa Ltda',
    });

    const dados = dadosDe(resultado);
    expect(dados.tipos).toHaveLength(2);
    expect(dados.terceiroEnvolvido).toBe('Fundição Alfa Ltda');
  });

  it('descarta cliente/fornecedor quando nenhum tipo o exige', () => {
    const resultado = schema.safeParse({
      ...ABERTURA_VALIDA,
      tipos: [TipoNaoConformidade.PRODUTO_SERVICO],
      terceiroEnvolvido: 'Fulano Ltda',
    });

    // O campo é escondido pela tela quando nenhum tipo o exige, mas o valor
    // digitado antes continua no estado do formulário. Gravá-lo poria um
    // fornecedor no FOR 004 de uma não conformidade que não envolve terceiro.
    expect(dadosDe(resultado).terceiroEnvolvido).toBeUndefined();
  });
});

describe('criarAberturaSchema — descrição', () => {
  it('recusa descrição vazia ou só com espaços', () => {
    const resultado = schema.safeParse({ ...ABERTURA_VALIDA, descricao: '   ' });

    expect(pathsDeErro(resultado)).toContain('descricao');
  });

  it('normaliza espaços nas bordas dos textos', () => {
    const resultado = schema.safeParse({ ...ABERTURA_VALIDA, descricao: '  falhou  ' });

    expect(dadosDe(resultado).descricao).toBe('falhou');

    // "os textos" é plural: `terceiroEnvolvido` também. Sem esta segunda
    // asserção, uma implementação que trimasse só a descrição gravaria
    // '  Fundição Alfa Ltda  ' e o nome sairia desalinhado no FOR 004.
    const comTerceiro = schema.safeParse({
      ...ABERTURA_VALIDA,
      tipos: [TipoNaoConformidade.PROVEDORES_EXTERNOS],
      terceiroEnvolvido: '  Fundição Alfa Ltda  ',
    });

    expect(dadosDe(comTerceiro).terceiroEnvolvido).toBe('Fundição Alfa Ltda');
  });

  it('recusa descrição acima do limite', () => {
    const resultado = schema.safeParse({
      ...ABERTURA_VALIDA,
      descricao: 'x'.repeat(5001),
    });

    expect(pathsDeErro(resultado)).toContain('descricao');
  });
});

describe('exigeTerceiroEnvolvido', () => {
  it('responde pelos quatro tipos', () => {
    // A condicional do escopo §5.4 é definida UMA vez e consumida pelos dois
    // lados: a tela decide se mostra o campo, o schema decide se o exige. Se
    // divergissem, apareceria campo obrigatório invisível (ou o contrário).
    expect(exigeTerceiroEnvolvido([TipoNaoConformidade.PROVEDORES_EXTERNOS])).toBe(true);
    expect(exigeTerceiroEnvolvido([TipoNaoConformidade.RECLAMACAO_CLIENTES])).toBe(true);
    expect(exigeTerceiroEnvolvido([TipoNaoConformidade.PRODUTO_SERVICO])).toBe(false);
    expect(exigeTerceiroEnvolvido([TipoNaoConformidade.FALHA_PROCESSOS_INTERNOS])).toBe(
      false,
    );

    // Lista vazia não exige nada (a obrigatoriedade de marcar ao menos um tipo
    // é do schema, não desta função).
    expect(exigeTerceiroEnvolvido([])).toBe(false);

    // A constante exportada é exatamente os dois tipos do escopo §5.4.
    expect([...TIPOS_QUE_EXIGEM_TERCEIRO].sort()).toEqual(
      [
        TipoNaoConformidade.PROVEDORES_EXTERNOS,
        TipoNaoConformidade.RECLAMACAO_CLIENTES,
      ].sort(),
    );
  });
});
