import { describe, it, expect } from 'vitest';

import {
  MAX_JUSTIFICATIVA_CANCELAMENTO,
  MAX_OBSERVACOES,
  cancelamentoSchema,
  criarVerificacaoSchema,
  type EntradaCancelamento,
  type EntradaVerificacao,
} from '../../src/schemas/verificacao';

/**
 * Testes TDD dos schemas da seção 3 do FOR 004 e do cancelamento (@rnc/core,
 * src/schemas/verificacao) — E7 · T7.1 e T7.3, casos 1 a 16 do plano.
 *
 * Escopo §5.7: a verificação da eficácia é **exclusiva do RGQ** e traz data da
 * reinspeção (selecionável), "Solução foi adequada?" Sim/Não, **nº da RAC** — que
 * aparece e vira **obrigatório** no "Não" — e observações. §6: cancelar exige
 * **justificativa**.
 *
 * Como em `tratativa.test.ts`, o módulo exporta uma **fábrica**
 * (`criarVerificacaoSchema(hojeIso)`) e não um schema pronto: a regra "data da
 * reinspeção não futura" precisa saber que dia é hoje, e o core não lê relógio. A
 * data de referência é injetada e fixa nestes casos, o que os torna independentes
 * do dia em que a suíte roda.
 *
 * Três decisões ficam presas aqui:
 *
 * - **§8 (T11.3): o "Não" NÃO coleta mais número.** Até E11 · T11.1 a verificação
 *   inadequada exigia `numeroRacLegado`; com o módulo RAC, o vínculo virou real
 *   (`Rac.rncOrigemId`) e o RNC encerra ineficaz **direto**, oferecendo abrir o
 *   RAC à parte. `numeroRacLegado`/`exigeNumeroRac` saíram do schema — o "Sim" e o
 *   "Não" são simétricos aqui, sem campo condicional.
 * - **Premissa assumida — data da reinspeção não futura** (decisão 8 do plano).
 *   §5.7 só diz "selecionável"; a regra entra por coerência com `dataOcorrido`
 *   (§5.4) e `dataResolucao` (§5.6): quem assina declara que a reinspeção
 *   **aconteceu**. Não se exige `dataReinspecao >= dataResolucao`, pela mesma
 *   razão que a tratativa não exige `>= dataAbertura`.
 * - **`observacoes` é opcional** (§5.7 não a marca como obrigatória), com o mesmo
 *   teto de 5000 das demais descrições.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

/** Data de referência fixa: "hoje" para todos os casos deste arquivo. */
const HOJE = '2026-07-21';

const schema = criarVerificacaoSchema(HOJE);

/** Verificação mínima e válida — cada caso altera só o que está testando. */
const VERIFICACAO_VALIDA = {
  dataReinspecao: '2026-07-20',
  solucaoAdequada: true,
  observacoes: 'Reinspeção conforme.',
};

/** Cancelamento mínimo e válido (§6). */
const CANCELAMENTO_VALIDO = {
  rncId: 'r1',
  justificativa: 'Aberta em duplicidade da 0012/2026.',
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

describe('criarVerificacaoSchema — solução adequada (§8: sem nº digitado)', () => {
  it('aceita a verificação com solução adequada', () => {
    const resultado = schema.safeParse(VERIFICACAO_VALIDA);

    const dados = dadosDe<EntradaVerificacao>(resultado);
    expect(dados.solucaoAdequada).toBe(true);
    expect(dados.dataReinspecao).toBe('2026-07-20');
    expect(dados.observacoes).toBe('Reinspeção conforme.');
  });

  it('aceita a verificação inadequada SEM exigir número (§8 · T11.3)', () => {
    // O "Não" deixou de exigir um número digitado: o RNC encerra ineficaz direto,
    // e o vínculo com o RAC (`Rac.rncOrigemId`) é oferecido à parte. Antes, esta
    // mesma entrada falhava por falta de `numeroRacLegado`.
    const resultado = schema.safeParse({ ...VERIFICACAO_VALIDA, solucaoAdequada: false });

    const dados = dadosDe<EntradaVerificacao>(resultado);
    expect(dados.solucaoAdequada).toBe(false);
  });

  it('descarta um número legado enviado por engano — o campo saiu do schema', () => {
    // `numeroRacLegado` não é mais entrada da verificação (§8). Se um cliente o
    // postar (endpoint HTTP), o `strip` do `z.object` o descarta — não vira dado.
    const resultado = schema.safeParse({
      ...VERIFICACAO_VALIDA,
      solucaoAdequada: false,
      numeroRacLegado: 'RAC 012/2026',
    });

    const dados = dadosDe<Record<string, unknown>>(resultado);
    expect(dados).not.toHaveProperty('numeroRacLegado');
    expect(JSON.stringify(dados)).not.toContain('RAC 012/2026');
  });
});

describe('criarVerificacaoSchema — data da reinspeção', () => {
  it('recusa data de reinspeção futura', () => {
    const resultado = schema.safeParse({
      ...VERIFICACAO_VALIDA,
      dataReinspecao: '2026-07-22',
    });

    // Premissa assumida do plano (decisão 8): quem assina a seção 3 declara que
    // a reinspeção **aconteceu**. Uma data futura encerraria o documento com uma
    // verificação que ainda não foi feita — e não há reabertura (§3).
    expect(pathsDeErro(resultado)).toContain('dataReinspecao');
  });

  it('aceita a reinspeção feita hoje', () => {
    const resultado = schema.safeParse({ ...VERIFICACAO_VALIDA, dataReinspecao: HOJE });

    // O limite é INCLUSIVO: reinspecionar e encerrar no mesmo dia é o caso
    // comum. Um `<` no lugar de `<=` inviabilizaria o uso.
    expect(dadosDe<EntradaVerificacao>(resultado).dataReinspecao).toBe(HOJE);
  });

  it('recusa data que não existe no calendário', () => {
    const resultado = schema.safeParse({
      ...VERIFICACAO_VALIDA,
      dataReinspecao: '2026-02-31',
    });

    // Formato e calendário são verificações separadas: `2026-02-31` casa com
    // `AAAA-MM-DD` e mesmo assim não existe. Sem `ehDataIso`, viraria 03/03 na
    // conversão para instante.
    expect(pathsDeErro(resultado)).toContain('dataReinspecao');
  });
});

describe('criarVerificacaoSchema — observações e chaves estranhas', () => {
  it('observações vazias viram ausência', () => {
    const resultado = schema.safeParse({ ...VERIFICACAO_VALIDA, observacoes: '   ' });

    const dados = dadosDe<EntradaVerificacao>(resultado);

    // Campo opcional (§5.7 não o marca como obrigatório): espaço em branco não
    // pode virar uma observação "preenchida" que não observa nada, impressa no
    // FOR 004 como se o RGQ tivesse escrito algo.
    expect(dados.observacoes).toBeUndefined();
  });

  it('recusa observações acima do limite', () => {
    // Mesmo teto das demais descrições longas do formulário.
    expect(MAX_OBSERVACOES).toBe(5000);

    const resultado = schema.safeParse({
      ...VERIFICACAO_VALIDA,
      observacoes: 'x'.repeat(5001),
    });

    expect(pathsDeErro(resultado)).toContain('observacoes');
  });

  it('descarta campos que não pertencem à seção 3', () => {
    const resultado = schema.safeParse({
      ...VERIFICACAO_VALIDA,
      status: 'ENCERRADA_EFICAZ',
      rgqId: 'forjado',
    });

    const dados = dadosDe<EntradaVerificacao>(resultado);
    const chaves = Object.keys(dados);

    // Server action é endpoint HTTP: qualquer um posta o que quiser. O `strip`
    // do `z.object` é o que impede um `status` forjado (escolher o desfecho do
    // encerramento sem passar pela máquina de estados) e um `rgqId` forjado
    // (assinar a verificação em nome de outra pessoa, §4) de chegarem ao `data`
    // do Prisma.
    expect(chaves).not.toContain('status');
    expect(chaves).not.toContain('rgqId');

    // Prova de que a asserção acima não é vacuosa: a carga existe e traz a
    // seção 3.
    expect(chaves).toContain('dataReinspecao');
    expect(chaves).toContain('solucaoAdequada');
    expect(JSON.stringify(dados)).not.toContain('forjado');
  });
});

describe('cancelamentoSchema', () => {
  it('cancelamento exige justificativa', () => {
    const resultado = cancelamentoSchema.safeParse({
      ...CANCELAMENTO_VALIDO,
      justificativa: '   ',
    });

    // §6 é literal: cancelar é "RGQ **com justificativa**". Espaço em branco
    // satisfaria um `min(1)` cru e deixaria um documento cancelado sem dizer
    // por quê — e o cancelamento é definitivo (§3, sem reabertura).
    expect(pathsDeErro(resultado)).toContain('justificativa');
  });

  it('cancelamento aceita justificativa preenchida', () => {
    const resultado = cancelamentoSchema.safeParse(CANCELAMENTO_VALIDO);

    // O objeto inteiro: é o que prova que a normalização não perdeu nem inventou
    // campo no caminho (o cancelamento não pede senha — decisão 5 do plano —, e
    // quem cancela vem da sessão).
    expect(dadosDe<EntradaCancelamento>(resultado)).toEqual(CANCELAMENTO_VALIDO);
  });

  it('cancelamento recusa RNC sem id e justificativa longa demais', () => {
    const semRnc = cancelamentoSchema.safeParse({ ...CANCELAMENTO_VALIDO, rncId: '' });

    // Sem `rncId` o `where` do `updateMany` perderia a única condição que
    // identifica a linha — e uma escrita condicional sem id é uma escrita em
    // massa.
    expect(pathsDeErro(semRnc)).toContain('rncId');

    expect(MAX_JUSTIFICATIVA_CANCELAMENTO).toBe(1000);

    const longa = cancelamentoSchema.safeParse({
      ...CANCELAMENTO_VALIDO,
      justificativa: 'x'.repeat(1001),
    });

    // Teto menor que o das descrições do formulário: a justificativa é um
    // motivo administrativo, não uma seção do FOR 004.
    expect(pathsDeErro(longa)).toContain('justificativa');
  });
});
