import { describe, it, expect } from 'vitest';

import { Papel, StatusRac } from '../../src/enums';
import type { UsuarioSessao } from '../../src/tipos';
import { GrupoPendenciaRac, pendenciasRacDe, type PendenciaRac } from '../../src/pendencias-rac';

/**
 * Testes TDD das pendências do RAC (@rnc/core, src/pendencias-rac) — E11 + **E12**.
 *
 * O sino do RAC. Os grupos, depois da E12:
 *
 * - `MEU_TRATAMENTO` (todos) — o RAC `ABERTO`/`EM_TRATAMENTO` cujo
 *   `responsavelProcessoId` sou eu (§7.2).
 * - `MINHAS_ACOES` (todos) — o RAC `EM_TRATAMENTO` em que eu sou responsável por
 *   uma ação do plano ainda em aberto (§7.4).
 * - `VERIFICACAO` (só o RGQ) — o RAC `AGUARDANDO_VERIFICACAO`, sem filtro de
 *   responsável (o RGQ verifica qualquer um, §7.3).
 *
 * Como no RNC, o modal é **"o que eu preciso responder"**, e não "o que eu
 * enxergo": o líder recebe exatamente os mesmos grupos do comum.
 *
 * Invariante coberta por teste: **nenhum grupo aponta para estado encerrado** —
 * pendência de RAC encerrado é trabalho fantasma, e o contador do sino mostraria
 * um número que nunca zera.
 *
 * Funções puras: sem I/O, sem Prisma.
 */

const STATUS_RAC_ENCERRADOS: readonly StatusRac[] = [
  StatusRac.ENCERRADO_EFICAZ,
  StatusRac.ENCERRADO_INEFICAZ,
  StatusRac.CANCELADO,
];

function usuario(papel: Papel): UsuarioSessao {
  return { id: 'u1', username: 'ana', nome: 'Ana Lima', papel, setorId: 's1' };
}

function grupos(papel: Papel): GrupoPendenciaRac[] {
  return pendenciasRacDe(usuario(papel)).map((pendencia) => pendencia.grupo);
}

function grupoDe(pendencias: PendenciaRac[], grupo: GrupoPendenciaRac): PendenciaRac {
  const encontrado = pendencias.find((pendencia) => pendencia.grupo === grupo);
  if (!encontrado) {
    throw new Error(`esperava o grupo ${grupo} entre as pendências, e não estava lá`);
  }
  return encontrado;
}

describe('pendenciasRacDe — o responsável pelo processo e de ação', () => {
  it('todos recebem o grupo do próprio tratamento', () => {
    const pendencias = pendenciasRacDe(usuario(Papel.COMUM));

    expect(grupoDe(pendencias, GrupoPendenciaRac.MEU_TRATAMENTO).where).toEqual({
      statusEm: [StatusRac.ABERTO, StatusRac.EM_TRATAMENTO],
      responsavelProcessoId: 'u1',
    });
  });

  it('todos recebem o grupo das próprias ações em aberto', () => {
    // §7.4: a ação aparece no sino do responsável dela, com o RAC — em
    // EM_TRATAMENTO, filtrada por `acaoDe = eu`. Sem `responsavelProcessoId`
    // (posso ser responsável de uma ação sem ser o do processo).
    const pendencias = pendenciasRacDe(usuario(Papel.COMUM));

    const minhasAcoes = grupoDe(pendencias, GrupoPendenciaRac.MINHAS_ACOES);
    expect(minhasAcoes.where.statusEm).toEqual([StatusRac.EM_TRATAMENTO]);
    expect(minhasAcoes.where.acaoDe).toBe('u1');
    expect(minhasAcoes.where.responsavelProcessoId).toBeUndefined();
  });

  it('o líder recebe exatamente os mesmos grupos do comum', () => {
    // §9 (e a herança do RNC): o sino é "o que eu respondo", não "o que eu
    // enxergo". Ser líder não traz pendência dos outros.
    expect(pendenciasRacDe(usuario(Papel.LIDER_SETOR))).toEqual(
      pendenciasRacDe(usuario(Papel.COMUM)),
    );
  });
});

describe('pendenciasRacDe — a fila de verificação do RGQ', () => {
  it('o RGQ ganha o grupo de verificação, sem filtro de responsável', () => {
    const pendencias = pendenciasRacDe(usuario(Papel.RGQ));

    const verificacao = grupoDe(pendencias, GrupoPendenciaRac.VERIFICACAO);
    // O RGQ verifica QUALQUER RAC que aguarda verificação — não só os "dele".
    expect(verificacao.where).toEqual({ statusEm: [StatusRac.AGUARDANDO_VERIFICACAO] });
    expect(verificacao.where.responsavelProcessoId).toBeUndefined();
    expect(verificacao.where.acaoDe).toBeUndefined();
  });

  it('o RGQ também tem o tratamento e as ações — pode ser designado como qualquer um', () => {
    expect(grupos(Papel.RGQ)).toEqual(
      expect.arrayContaining([
        GrupoPendenciaRac.MEU_TRATAMENTO,
        GrupoPendenciaRac.MINHAS_ACOES,
        GrupoPendenciaRac.VERIFICACAO,
      ]),
    );
  });

  it('comum e líder NÃO recebem a fila de verificação', () => {
    // O modal é "o que eu respondo": verificar é do RGQ (§7.3).
    expect(grupos(Papel.COMUM)).not.toContain(GrupoPendenciaRac.VERIFICACAO);
    expect(grupos(Papel.LIDER_SETOR)).not.toContain(GrupoPendenciaRac.VERIFICACAO);
  });
});

describe('invariante estrutural das pendências do RAC', () => {
  it('nenhum grupo aponta para estado encerrado', () => {
    // Pendência de RAC encerrado é trabalho fantasma, e o contador do sino
    // mostraria um número que nunca zera.
    let statusInspecionados = 0;

    for (const papel of Object.values(Papel)) {
      for (const pendencia of pendenciasRacDe(usuario(papel))) {
        for (const status of pendencia.where.statusEm) {
          expect(STATUS_RAC_ENCERRADOS).not.toContain(status);
          statusInspecionados += 1;
        }
      }
    }

    // Não vacuidade: houve status a inspecionar.
    //   COMUM/LIDER: MEU_TRATAMENTO (2) + MINHAS_ACOES (1) = 3 cada → 6
    //   RGQ:         3 + VERIFICACAO (1) = 4
    // Total 10.
    expect(statusInspecionados).toBe(10);
  });
});
