import { describe, expect, it } from 'vitest';

import { origensPermitidas, serverActionsConfig } from '@/lib/config-server-actions';

/**
 * Testes TDD do config de `serverActions` (@rnc/web, lib/config-server-actions)
 * — T10.5 · Fase E-4.
 *
 * O `next.config.mjs` passa a definir `experimental.serverActions.{ bodySizeLimit,
 * allowedOrigins }`, com as origens vindas da env `ALLOWED_ORIGINS` (CSV → array).
 * Para tornar isso testável em `node` SEM avaliar o `next.config.mjs` inteiro (que
 * faz resolução de caminho e não é um alvo de teste), a lógica de origens mora
 * num módulo pequeno e PURO — `apps/web/lib/config-server-actions.ts` — que o
 * `next.config` consome. Este é o contrato que a implementação precisa seguir:
 *
 * - `origensPermitidas(raw: string | undefined): string[]` — quebra o CSV por
 *   vírgula, apara espaços e descarta vazios; `undefined`/`''` → `[]`.
 * - `serverActionsConfig(env: { ALLOWED_ORIGINS?: string }): { bodySizeLimit:
 *   string; allowedOrigins: string[] }` — `bodySizeLimit` fixo em `'1mb'`,
 *   `allowedOrigins` derivado de `origensPermitidas(env.ALLOWED_ORIGINS)`.
 *
 * (Se `next.config.mjs` não puder importar TS diretamente, ele espelha esta MESMA
 * lógica pura; o alvo de teste é o helper, não o config.)
 */

describe('origensPermitidas — CSV do ALLOWED_ORIGINS vira lista', () => {
  it('quebra por vírgula e apara os espaços', () => {
    const origens = origensPermitidas('a, b');

    expect(origens).toEqual(['a', 'b']);
  });

  it('descarta entradas vazias entre as vírgulas', () => {
    const origens = origensPermitidas('a, , b,');

    expect(origens).toEqual(['a', 'b']);
  });

  it('sem a variável (undefined ou vazia), a lista é vazia', () => {
    const semVar = origensPermitidas(undefined);
    const vazia = origensPermitidas('');

    expect(semVar).toEqual([]);
    expect(vazia).toEqual([]);
  });
});

describe('serverActionsConfig — limite de corpo fixo e origens do ambiente', () => {
  it('com ALLOWED_ORIGINS define bodySizeLimit 1mb e a lista de origens', () => {
    const config = serverActionsConfig({ ALLOWED_ORIGINS: 'a, b' });

    expect(config.bodySizeLimit).toBe('1mb');
    expect(config.allowedOrigins).toEqual(['a', 'b']);
  });

  it('sem ALLOWED_ORIGINS, as origens ficam vazias mas o limite continua', () => {
    const config = serverActionsConfig({});

    expect(config.bodySizeLimit).toBe('1mb');
    expect(config.allowedOrigins).toEqual([]);
  });
});
