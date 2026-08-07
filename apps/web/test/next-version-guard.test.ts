import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

/**
 * Guarda de supply chain — piso da versão do `next` (@rnc/web) — T10.5 · Fase F-1.
 *
 * O CVE-2025-29927 permitia dar bypass no middleware (a guarda de sessão desta
 * app) com um header forjado; a correção entrou no `next@15.2.3`. Este teste é a
 * rede de segurança contra uma regressão de dependência: se um lockfile trouxer
 * de volta um `next` abaixo do piso, ele falha ANTES do deploy.
 *
 * A comparação é semver DE VERDADE (parse de major.minor.patch), nunca de string:
 * `'15.10.0' < '15.9.0'` como texto (porque `'1' < '9'`) daria um falso negativo
 * — o primeiro caso trava esse erro.
 */

const resolverModulo = createRequire(import.meta.url);

/** Piso corrigido do CVE-2025-29927. */
const PISO_NEXT = '15.2.3';

/** Extrai `[major, minor, patch]`, ignorando sufixos de pré-release/build. */
function parseSemver(versao: string): [number, number, number] {
  const nucleo = versao.split('+')[0]!.split('-')[0]!;
  const [maj = '0', min = '0', pat = '0'] = nucleo.split('.');
  const num = (parte: string) => Number.parseInt(parte, 10) || 0;
  return [num(maj), num(min), num(pat)];
}

/** `-1`/`0`/`1` comparando major, depois minor, depois patch — numericamente. */
function compararSemver(a: string, b: string): number {
  const [a0, a1, a2] = parseSemver(a);
  const [b0, b1, b2] = parseSemver(b);
  if (a0 !== b0) return a0 < b0 ? -1 : 1;
  if (a1 !== b1) return a1 < b1 ? -1 : 1;
  if (a2 !== b2) return a2 < b2 ? -1 : 1;
  return 0;
}

describe('supply chain — piso do next contra o CVE-2025-29927', () => {
  it('compara versões numericamente, não como texto', () => {
    // Os dois casos onde uma comparação de string erraria o sinal.
    const dezVsNove = compararSemver('15.10.0', '15.9.0');
    const patchMenor = compararSemver('15.2.3', '15.2.10');
    const iguais = compararSemver('15.2.3', '15.2.3');

    expect(dezVsNove).toBeGreaterThan(0);
    expect(patchMenor).toBeLessThan(0);
    expect(iguais).toBe(0);
  });

  it('a versão instalada do next é >= 15.2.3', () => {
    const { version } = resolverModulo('next/package.json') as { version: string };

    expect(compararSemver(version, PISO_NEXT)).toBeGreaterThanOrEqual(0);
  });
});
