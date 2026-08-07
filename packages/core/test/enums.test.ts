import { describe, it, expect } from 'vitest';

import {
  Papel,
  StatusRnc,
  TipoNaoConformidade,
  Disposicao,
  StatusRac,
  FormaDeteccao,
  TipoAcaoRac,
} from '../src/enums';

/**
 * Testes TDD dos enums compartilhados de @rnc/core.
 *
 * Os enums são a fonte de verdade replicada idêntica no schema.prisma.
 * O valor de cada membro precisa ser igual ao seu nome (ex.: ABERTA = 'ABERTA')
 * para que os dois lados casem. StatusRnc tem exatamente os seis estados do
 * ciclo — não existe estado de reabertura (escopo: sem reabertura).
 *
 * São valores puros: sem mock, sem I/O, sem banco. As comparações de conjunto
 * ignoram a ordem (usam Set / sort) — o critério é "mesmos elementos".
 */

/** Compara dois conjuntos de strings ignorando ordem e provando ausência de duplicatas. */
function ordenar(valores: readonly string[]): string[] {
  return [...valores].sort();
}

describe('Papel', () => {
  it('contém exatamente COMUM, LIDER_SETOR e RGQ', () => {
    const valores = Object.values(Papel);
    const esperado = ['COMUM', 'LIDER_SETOR', 'RGQ'];

    expect(ordenar(valores)).toEqual(ordenar(esperado));
    expect(new Set(valores)).toEqual(new Set(esperado));
    expect(valores).toHaveLength(esperado.length);
  });
});

describe('StatusRnc', () => {
  it('contém os seis estados do ciclo de vida', () => {
    const valores = Object.values(StatusRnc);
    const esperado = [
      'ABERTA',
      'EM_TRATATIVA',
      'AGUARDANDO_VERIFICACAO',
      'ENCERRADA_EFICAZ',
      'ENCERRADA_INEFICAZ',
      'CANCELADA',
    ];

    expect(ordenar(valores)).toEqual(ordenar(esperado));
    expect(new Set(valores)).toEqual(new Set(esperado));
    expect(valores).toHaveLength(esperado.length);
  });

  it('não contém estado de reabertura nem valor fora do conjunto documentado', () => {
    const valores = Object.values(StatusRnc);
    const documentados = new Set([
      'ABERTA',
      'EM_TRATATIVA',
      'AGUARDANDO_VERIFICACAO',
      'ENCERRADA_EFICAZ',
      'ENCERRADA_INEFICAZ',
      'CANCELADA',
    ]);

    // Guarda negativa: a regra "sem reabertura" do escopo.
    expect(valores).not.toContain('REABERTA');

    // Nenhum valor fora do conjunto documentado.
    const foraDoConjunto = valores.filter((valor) => !documentados.has(valor));
    expect(foraDoConjunto).toEqual([]);

    // Nenhum valor duplicado.
    expect(new Set(valores).size).toBe(valores.length);
  });
});

describe('TipoNaoConformidade', () => {
  it('contém os quatro tipos do FOR 004', () => {
    const valores = Object.values(TipoNaoConformidade);
    const esperado = [
      'PRODUTO_SERVICO',
      'PROVEDORES_EXTERNOS',
      'RECLAMACAO_CLIENTES',
      'FALHA_PROCESSOS_INTERNOS',
    ];

    expect(ordenar(valores)).toEqual(ordenar(esperado));
    expect(new Set(valores)).toEqual(new Set(esperado));
    expect(valores).toHaveLength(esperado.length);
  });
});

describe('Disposicao', () => {
  it('contém as cinco disposições, incluindo OUTRO', () => {
    const valores = Object.values(Disposicao);
    const esperado = [
      'CORRECAO',
      'DEVOLUCAO_FORNECEDOR',
      'RETORNO_SUSPENSAO_SERVICOS',
      'INFORMACAO_CLIENTE',
      'OUTRO',
    ];

    expect(ordenar(valores)).toEqual(ordenar(esperado));
    expect(new Set(valores)).toEqual(new Set(esperado));
    expect(valores).toContain('OUTRO');
    expect(valores).toHaveLength(esperado.length);
  });
});

/**
 * Enums do RAC (escopo do módulo RAC §10) — E11 · T11.1.
 *
 * Três enums novos, na MESMA forma `const object as const` dos quatro do RNC,
 * replicados idênticos no `schema.prisma`. O Prisma grava o *nome* do membro no
 * banco, então valor tem de ser igual à chave — a interoperabilidade em runtime
 * e em tipo é cobrada por `apps/web/test/enums-interop.test.ts`, que passa a
 * comparar **sete** enums com o client gerado.
 */
describe('StatusRac', () => {
  it('contém os seis estados do ciclo de vida do RAC', () => {
    const valores = Object.values(StatusRac);
    const esperado = [
      'ABERTO',
      'EM_TRATAMENTO',
      'AGUARDANDO_VERIFICACAO',
      'ENCERRADO_EFICAZ',
      'ENCERRADO_INEFICAZ',
      'CANCELADO',
    ];

    expect(ordenar(valores)).toEqual(ordenar(esperado));
    expect(new Set(valores)).toEqual(new Set(esperado));
    // Cardinalidade em número literal: dois conjuntos vazios passariam no
    // `toEqual` acima. São seis, como o ciclo do RNC — e, como ele, sem
    // reabertura (ENCERRADO_EFICAZ, ENCERRADO_INEFICAZ e CANCELADO são terminais).
    expect(valores).toHaveLength(6);
    expect(valores).not.toContain('REABERTO');
  });
});

describe('FormaDeteccao', () => {
  it('contém as seis formas de detecção do FOR 005', () => {
    const valores = Object.values(FormaDeteccao);
    const esperado = [
      'AUDITORIA_INTERNA',
      'AUDITORIA_EXTERNA',
      'REGISTRO_SAIDAS_NAO_CONFORMES',
      'ANALISE_DESEMPENHO',
      'PROCESSO',
      'OUTROS',
    ];

    expect(ordenar(valores)).toEqual(ordenar(esperado));
    expect(new Set(valores)).toEqual(new Set(esperado));
    expect(valores).toHaveLength(6);
    // A forma que acende o vínculo com o RNC (§7.1) precisa existir de fato.
    expect(valores).toContain('REGISTRO_SAIDAS_NAO_CONFORMES');
  });
});

describe('TipoAcaoRac', () => {
  it('contém exatamente IMEDIATA e CORRETIVA', () => {
    const valores = Object.values(TipoAcaoRac);
    const esperado = ['IMEDIATA', 'CORRETIVA'];

    expect(ordenar(valores)).toEqual(ordenar(esperado));
    expect(new Set(valores)).toEqual(new Set(esperado));
    expect(valores).toHaveLength(2);
  });
});

describe('Sincronia dos enums com o Prisma', () => {
  it('todo membro de enum tem valor igual ao próprio nome', () => {
    const enums: Record<string, Record<string, string>> = {
      Papel,
      StatusRnc,
      TipoNaoConformidade,
      Disposicao,
      StatusRac,
      FormaDeteccao,
      TipoAcaoRac,
    };

    const divergentes: Array<{ enum: string; chave: string; valor: string }> = [];

    for (const [nomeEnum, membros] of Object.entries(enums)) {
      for (const [chave, valor] of Object.entries(membros)) {
        if (chave !== valor) {
          divergentes.push({ enum: nomeEnum, chave, valor });
        }
      }
    }

    // Se alguém digitar `ABERTA = 'aberta'`, este teste falha e aponta o membro.
    expect(divergentes).toEqual([]);
  });
});
