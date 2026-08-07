import { describe, it, expect } from 'vitest';

import { FormaDeteccao } from '../../src/enums';
import {
  criarAberturaRacSchema,
  exigeFormaDeteccaoRef,
} from '../../src/schemas/abertura-rac';

/**
 * Testes TDD do schema de abertura do RAC (@rnc/core, src/schemas/abertura-rac) —
 * E11 · T11.2, casos 24 a 28 do plano.
 *
 * Espelha `schemas/abertura.ts` do RNC: **fábrica** `criarAberturaRacSchema(hojeIso)`
 * (a data de referência é injetada — o core não lê relógio) com um campo
 * condicional definido UMA vez e consumido pela UI e pela validação.
 *
 * O condicional aqui é a **forma de detecção** (§7.1): AUDITORIA_INTERNA (nº),
 * AUDITORIA_EXTERNA (nº), PROCESSO (qual) e OUTROS (descrever) exigem a
 * referência em `formaDeteccaoRef`; REGISTRO_SAIDAS_NAO_CONFORMES e
 * ANALISE_DESEMPENHO não. `exigeFormaDeteccaoRef(forma)` é a regra única.
 *
 * O **path** de cada erro importa: é ele que põe a mensagem embaixo do campo
 * certo no formulário.
 */

const HOJE_ISO = '2026-07-21';

/** Entrada válida da abertura; cada caso altera só o que está testando. */
function entrada(extra: Record<string, unknown> = {}) {
  return {
    dataDeteccao: '2026-07-20',
    responsavelProcessoId: 'u-resp',
    responsavelProcessoSetorId: 's-producao',
    formaDeteccao: FormaDeteccao.AUDITORIA_INTERNA,
    formaDeteccaoRef: 'AI-2026-03',
    descricaoNc: 'Não conformidade reincidente na etapa de solda.',
    abrangencia: 'Linha 2, turno da tarde.',
    ...extra,
  };
}

/** Caminho do primeiro erro Zod, como string com pontos. */
function paths(resultado: { success: boolean; error?: { issues: { path: (string | number)[] }[] } }) {
  if (resultado.success) return [];
  return resultado.error!.issues.map((issue) => issue.path.join('.'));
}

describe('exigeFormaDeteccaoRef', () => {
  it('exige referência nas formas com parêntese do FOR 005, e só nelas', () => {
    // A regra única que a UI e o schema compartilham. Sem esta asserção, os casos
    // 25/26 poderiam concordar com uma implementação que exigisse referência de
    // todas as formas (ou de nenhuma).
    expect(exigeFormaDeteccaoRef(FormaDeteccao.AUDITORIA_INTERNA)).toBe(true);
    expect(exigeFormaDeteccaoRef(FormaDeteccao.AUDITORIA_EXTERNA)).toBe(true);
    expect(exigeFormaDeteccaoRef(FormaDeteccao.PROCESSO)).toBe(true);
    expect(exigeFormaDeteccaoRef(FormaDeteccao.OUTROS)).toBe(true);

    expect(exigeFormaDeteccaoRef(FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES)).toBe(false);
    expect(exigeFormaDeteccaoRef(FormaDeteccao.ANALISE_DESEMPENHO)).toBe(false);
  });
});

describe('criarAberturaRacSchema', () => {
  it('aceita a abertura com forma que exige referência', () => {
    // Caso 24 — caminho feliz.
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(entrada());

    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.formaDeteccaoRef).toBe('AI-2026-03');
      expect(resultado.data.descricaoNc).toBe('Não conformidade reincidente na etapa de solda.');
    }
  });

  it('exige a referência quando a forma pede', () => {
    // Caso 25. PROCESSO precisa do "qual"; sem ele, erro no path `formaDeteccaoRef`
    // (e não em `formaDeteccao`) — é ele que põe a mensagem no campo a preencher.
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({ formaDeteccao: FormaDeteccao.PROCESSO, formaDeteccaoRef: '' }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('formaDeteccaoRef');
  });

  it('descarta a referência quando a forma não pede', () => {
    // Caso 26 — borda. "Registro de Saídas Não Conformes" não tem parêntese: a
    // tela esconde o campo, mas um valor digitado antes continua no estado do
    // formulário. Gravá-lo poria uma referência que a forma não comporta.
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({
        formaDeteccao: FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES,
        formaDeteccaoRef: 'resíduo que sobrou no formulário',
      }),
    );

    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.formaDeteccaoRef).toBeUndefined();
    }
  });

  it('recusa data de detecção futura ou inválida', () => {
    // Caso 27. As duas verificações são separadas: calendário real e "não futura".
    const futura = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({ dataDeteccao: '2026-07-22' }),
    );
    const inexistente = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({ dataDeteccao: '2026-02-31' }),
    );

    expect(futura.success).toBe(false);
    expect(paths(futura)).toContain('dataDeteccao');
    expect(inexistente.success).toBe(false);
    expect(paths(inexistente)).toContain('dataDeteccao');
  });

  it('exige responsável pelo processo, descrição e abrangência', () => {
    // Caso 28.
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({ responsavelProcessoId: '', descricaoNc: '   ', abrangencia: '' }),
    );

    expect(resultado.success).toBe(false);
    const caminhos = paths(resultado);
    expect(caminhos).toContain('responsavelProcessoId');
    expect(caminhos).toContain('descricaoNc');
    expect(caminhos).toContain('abrangencia');
  });
});

/**
 * Vínculos `rncOrigemId` e `novaAcaoDeId` (Fase D).
 *
 * Hoje os dois "driblam o Zod": não são declarados no schema, então o
 * `z.object` os **estripa** e a action lê o valor CRU da entrada — um id forjado
 * ou malformado desce direto para o `create`. Declarados, passam a ser validados
 * (opcionais, mas não vazios quando presentes) e chegam por `analise.data`, não
 * por `entrada`.
 */
describe('criarAberturaRacSchema — vínculos rncOrigemId e novaAcaoDeId', () => {
  it('aceita a abertura sem vínculo (RAC direto)', () => {
    // Ausência é válida: o RAC pode nascer direto (§5.2), sem RNC nem RAC pai.
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(entrada());

    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.rncOrigemId).toBeUndefined();
      expect(resultado.data.novaAcaoDeId).toBeUndefined();
    }
  });

  it('preserva rncOrigemId e novaAcaoDeId válidos', () => {
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({ rncOrigemId: 'rnc-42', novaAcaoDeId: 'rac-pai' }),
    );

    // Declarados no schema, chegam ao `data` (e à action por `analise.data`).
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.rncOrigemId).toBe('rnc-42');
      expect(resultado.data.novaAcaoDeId).toBe('rac-pai');
    }
  });

  it('recusa rncOrigemId presente porém vazio/em branco', () => {
    // Um id em branco é forjado — não chega ao `create`.
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({ rncOrigemId: '   ' }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('rncOrigemId');
  });

  it('recusa novaAcaoDeId presente porém vazio/em branco', () => {
    const resultado = criarAberturaRacSchema(HOJE_ISO).safeParse(
      entrada({ novaAcaoDeId: '' }),
    );

    expect(resultado.success).toBe(false);
    expect(paths(resultado)).toContain('novaAcaoDeId');
  });
});
