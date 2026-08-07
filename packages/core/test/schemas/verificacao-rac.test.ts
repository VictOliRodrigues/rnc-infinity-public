import { describe, it, expect } from 'vitest';

import {
  MAX_VERIFICACAO_RAC_OBS,
  MAX_JUSTIFICATIVA_CANCELAMENTO_RAC,
  cancelamentoRacSchema,
  criarVerificacaoRacSchema,
  type EntradaCancelamentoRac,
  type EntradaVerificacaoRac,
} from '../../src/schemas/verificacao-rac';

/**
 * Testes TDD dos schemas da verificação (campo 10) e do cancelamento do RAC
 * (@rnc/core, src/schemas/verificacao-rac) — E12.
 *
 * §7.3 do módulo: a verificação é **exclusiva do RGQ** e traz Implementação
 * (Sim/Não), Eficaz (Sim/Não) e Observações (texto longo). A "Nova Ação" **não é
 * campo do schema**: ela é consequência do `eficaz = false` (o RAC encerra
 * ineficaz e o sistema oferece encadear um novo RAC), como o desfecho da
 * verificação do RNC decorre de "solução adequada?".
 *
 * §9: cancelar exige **justificativa**. Como no RNC (`cancelamentoSchema`), o
 * schema do cancelamento **não tem senha** — cancelar é ato administrativo, não
 * assinatura (§4 do módulo lista duas assinaturas: a do responsável pelo processo
 * e a do RGQ na verificação).
 *
 * O módulo exporta uma **fábrica** (`criarVerificacaoRacSchema(hojeIso)`), como os
 * demais schemas do sistema, mantida por simetria (a data de referência fica
 * disponível para validações futuras), e o cancelamento como schema pronto.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo certo.
 */

const HOJE = '2026-07-21';
const schema = criarVerificacaoRacSchema(HOJE);

/** Verificação mínima e válida — cada caso altera só o que está testando. */
const VERIFICACAO_VALIDA = {
  implementado: true,
  eficaz: true,
  observacoes: 'Ação implementada e sem reincidência na reinspeção.',
};

const CANCELAMENTO_VALIDO = {
  racId: 'rac1',
  justificativa: 'Aberto em duplicidade do RAC 0012/2026.',
};

type Analise = {
  success: boolean;
  data?: unknown;
  error?: {
    issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string }>;
  };
};

function pathsDeErro(resultado: Analise): string[] {
  if (resultado.success) {
    throw new Error(`esperava falha de validação, mas passou: ${JSON.stringify(resultado.data)}`);
  }
  const issues = resultado.error?.issues ?? [];
  if (issues.length === 0) {
    throw new Error('esperava ao menos um erro de validação, e não houve nenhum');
  }
  return issues.map((issue) => issue.path.join('.'));
}

function dadosDe<T>(resultado: Analise): T {
  if (!resultado.success) {
    throw new Error(`esperava sucesso, mas falhou: ${JSON.stringify(resultado.error?.issues)}`);
  }
  return resultado.data as T;
}

describe('criarVerificacaoRacSchema — campo 10', () => {
  it('aceita a verificação com implementação e eficácia', () => {
    const resultado = schema.safeParse(VERIFICACAO_VALIDA);

    const dados = dadosDe<EntradaVerificacaoRac>(resultado);
    expect(dados.implementado).toBe(true);
    expect(dados.eficaz).toBe(true);
    expect(dados.observacoes).toBe('Ação implementada e sem reincidência na reinspeção.');
  });

  it('aceita a verificação ineficaz (o ramo que encadeia Nova Ação)', () => {
    const resultado = schema.safeParse({ ...VERIFICACAO_VALIDA, eficaz: false });

    const dados = dadosDe<EntradaVerificacaoRac>(resultado);
    expect(dados.eficaz).toBe(false);
  });

  it('recusa a verificação sem informar a eficácia', () => {
    // É a resposta que decide o desfecho (encerrar eficaz × ineficaz + Nova
    // Ação). Sem ela, não há como saber como encerrar.
    const resultado = schema.safeParse({ implementado: true, observacoes: 'x' });

    expect(pathsDeErro(resultado)).toContain('eficaz');
  });

  it('recusa a verificação sem informar a implementação', () => {
    const resultado = schema.safeParse({ eficaz: true, observacoes: 'x' });

    expect(pathsDeErro(resultado)).toContain('implementado');
  });

  it('observações vazias viram ausência', () => {
    const resultado = schema.safeParse({ ...VERIFICACAO_VALIDA, observacoes: '   ' });

    const dados = dadosDe<EntradaVerificacaoRac>(resultado);
    // Campo opcional: espaço em branco não pode virar observação "preenchida"
    // impressa no FOR 005 como se o RGQ tivesse escrito algo.
    expect(dados.observacoes).toBeUndefined();
  });

  it('recusa observações acima do limite', () => {
    expect(MAX_VERIFICACAO_RAC_OBS).toBe(5000);

    const resultado = schema.safeParse({
      ...VERIFICACAO_VALIDA,
      observacoes: 'x'.repeat(5001),
    });

    expect(pathsDeErro(resultado)).toContain('observacoes');
  });

  it('descarta campos que não pertencem à verificação', () => {
    const resultado = schema.safeParse({
      ...VERIFICACAO_VALIDA,
      status: 'ENCERRADO_EFICAZ',
      rgqId: 'forjado',
    });

    const dados = dadosDe<Record<string, unknown>>(resultado);
    const chaves = Object.keys(dados);

    // O `strip` do `z.object` impede um `status` forjado (escolher o desfecho sem
    // passar pela máquina de estados) e um `rgqId` forjado (assinar em nome de
    // outra pessoa) de chegarem ao `data` do Prisma.
    expect(chaves).not.toContain('status');
    expect(chaves).not.toContain('rgqId');
    expect(chaves).toContain('implementado');
    expect(chaves).toContain('eficaz');
    expect(JSON.stringify(dados)).not.toContain('forjado');
  });
});

describe('cancelamentoRacSchema', () => {
  it('cancelamento exige justificativa', () => {
    const resultado = cancelamentoRacSchema.safeParse({
      ...CANCELAMENTO_VALIDO,
      justificativa: '   ',
    });

    // §9 é literal: cancelar é "RGQ com justificativa". Espaço em branco
    // satisfaria um `min(1)` cru e deixaria um documento cancelado sem dizer por
    // quê — e o cancelamento é definitivo (§4, sem reabertura).
    expect(pathsDeErro(resultado)).toContain('justificativa');
  });

  it('cancelamento aceita justificativa preenchida, sem senha', () => {
    const resultado = cancelamentoRacSchema.safeParse(CANCELAMENTO_VALIDO);

    // O objeto inteiro: prova que a normalização não perdeu nem inventou campo no
    // caminho (o cancelamento não pede senha; quem cancela vem da sessão).
    expect(dadosDe<EntradaCancelamentoRac>(resultado)).toEqual(CANCELAMENTO_VALIDO);
  });

  it('cancelamento recusa RAC sem id e justificativa longa demais', () => {
    const semRac = cancelamentoRacSchema.safeParse({ ...CANCELAMENTO_VALIDO, racId: '' });

    // Sem `racId` o `where` do `updateMany` perderia a única condição que
    // identifica a linha — e uma escrita condicional sem id é uma escrita em massa.
    expect(pathsDeErro(semRac)).toContain('racId');

    expect(MAX_JUSTIFICATIVA_CANCELAMENTO_RAC).toBe(1000);

    const longa = cancelamentoRacSchema.safeParse({
      ...CANCELAMENTO_VALIDO,
      justificativa: 'x'.repeat(1001),
    });

    expect(pathsDeErro(longa)).toContain('justificativa');
  });
});
