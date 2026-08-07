import { describe, it, expect } from 'vitest';

import {
  concluirAcaoRacSchema,
  type EntradaConcluirAcaoRac,
} from '../../src/schemas/plano-acao-rac';

/**
 * Testes TDD do schema de conclusão de ação do plano (@rnc/core,
 * src/schemas/plano-acao-rac) — E12.
 *
 * §7.4 do módulo: o responsável de uma linha do plano marca a **própria ação**
 * como concluída. É a validação mais enxuta do sistema — só os dois ids que
 * identificam a linha (`racId` e `racAcaoId`). Não há campo de conteúdo: quem
 * conclui e quando vêm do servidor (a sessão e o relógio), e o `strip` do
 * `z.object` impede um `concluidaPorId` ou `concluidaEm` forjado de chegar ao
 * `data` do Prisma por chamada direta da action.
 *
 * O **path** de cada erro importa: é ele que sinaliza qual id faltou.
 */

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

describe('concluirAcaoRacSchema', () => {
  it('aceita os dois ids que identificam a linha do plano', () => {
    const resultado = concluirAcaoRacSchema.safeParse({ racId: 'r1', racAcaoId: 'a1' });

    const dados = dadosDe<EntradaConcluirAcaoRac>(resultado);
    expect(dados).toEqual({ racId: 'r1', racAcaoId: 'a1' });
  });

  it('recusa quando falta o id da ação', () => {
    const resultado = concluirAcaoRacSchema.safeParse({ racId: 'r1', racAcaoId: '' });

    // Sem `racAcaoId` o `updateMany` marcaria "qualquer" ação minha — a guarda
    // fina do banco depende de ele identificar a linha exata.
    expect(pathsDeErro(resultado)).toContain('racAcaoId');
  });

  it('recusa quando falta o id do RAC', () => {
    const resultado = concluirAcaoRacSchema.safeParse({ racId: '   ', racAcaoId: 'a1' });

    expect(pathsDeErro(resultado)).toContain('racId');
  });

  it('descarta um carimbo de conclusão forjado', () => {
    const resultado = concluirAcaoRacSchema.safeParse({
      racId: 'r1',
      racAcaoId: 'a1',
      concluidaPorId: 'forjado',
      concluida: true,
    });

    const dados = dadosDe<Record<string, unknown>>(resultado);
    // Quem concluiu e quando são do servidor; o `strip` impede a versão forjada
    // de chegar ao `data` do Prisma.
    expect(Object.keys(dados)).toEqual(['racId', 'racAcaoId']);
    expect(JSON.stringify(dados)).not.toContain('forjado');
  });
});
