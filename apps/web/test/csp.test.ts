import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  NOME_HEADER_CSP_REQ,
  cspEnforce,
  nomeHeaderCspResposta,
  perfilHttps,
  politicaCsp,
} from '@/lib/csp';

/**
 * Testes TDD da CSP pura e Edge-safe (@rnc/web, lib/csp) — T10.5 · Fase E-3.
 *
 * O `middleware.ts` já montava a política inline; esta fase EXTRAI a política para
 * um módulo puro e testável, para que o corte "reporta → bloqueia" e o perfil
 * HTTPS sejam decididos por ENV (interruptor de rollback) sem tocar a espinha do
 * middleware. Contrato que a implementação de `lib/csp.ts` precisa respeitar:
 *
 * - `politicaCsp(nonce, { upgradeInsecure, ehDev }): string` — PURA (não lê env);
 *   `ehDev`/`upgradeInsecure` chegam por parâmetro, não de `process.env`.
 * - `cspEnforce(): boolean` — lê `CSP_ENFORCE`; default `false` (Report-Only),
 *   `'true'` liga o enforce.
 * - `perfilHttps(): boolean` — lê `CSP_UPGRADE_INSECURE` (NUNCA `NODE_ENV`).
 * - `NOME_HEADER_CSP_REQ: string` — header de REQUISIÇÃO, SEMPRE enforcing
 *   (`Content-Security-Policy`): é dele que o Next tira o nonce.
 * - `nomeHeaderCspResposta(): string` — header de RESPOSTA, escolhido por
 *   `cspEnforce()`: `Content-Security-Policy-Report-Only` por padrão,
 *   `Content-Security-Policy` quando o enforce está ligado.
 *
 * As funções de env leem `process.env` a cada chamada; os testes manipulam as
 * vars e RESTAURAM no `afterEach` (o processo do Vitest é compartilhado).
 */

const CHAVES_ENV = ['CSP_ENFORCE', 'CSP_UPGRADE_INSECURE', 'NODE_ENV'] as const;
const env = process.env as Record<string, string | undefined>;
let backup: Record<string, string | undefined> = {};

beforeEach(() => {
  backup = {};
  for (const chave of CHAVES_ENV) backup[chave] = env[chave];
  // Cada caso começa do estado "não definido" para as duas vars de corte.
  delete env.CSP_ENFORCE;
  delete env.CSP_UPGRADE_INSECURE;
});

afterEach(() => {
  for (const chave of CHAVES_ENV) {
    if (backup[chave] === undefined) delete env[chave];
    else env[chave] = backup[chave];
  }
});

describe('politicaCsp — política pura', () => {
  it('inclui script-src com nonce e strict-dynamic, e trava object/frame', () => {
    const politica = politicaCsp('N', { upgradeInsecure: false, ehDev: false });

    // Padrão suportado do App Router: o script marcado com o nonce carrega os
    // demais via strict-dynamic. `object-src`/`frame-ancestors` fechados é o
    // núcleo anti-injeção — se quebrar, é o mais caro.
    expect(politica).toContain(`script-src 'self' 'nonce-N' 'strict-dynamic'`);
    expect(politica).toContain(`object-src 'none'`);
    expect(politica).toContain(`frame-ancestors 'none'`);
    // Fora de dev, `unsafe-eval` NUNCA aparece.
    expect(politica).not.toContain('unsafe-eval');
  });

  it('inclui upgrade-insecure-requests apenas quando upgradeInsecure é true', () => {
    const com = politicaCsp('N', { upgradeInsecure: true, ehDev: false });
    const sem = politicaCsp('N', { upgradeInsecure: false, ehDev: false });

    // Ligá-lo no perfil LAN/HTTP quebraria subrecursos same-origin (promovidos a
    // https inexistente); por isso é opt-in por parâmetro.
    expect(com).toContain('upgrade-insecure-requests');
    expect(sem).not.toContain('upgrade-insecure-requests');
  });

  it('inclui unsafe-eval apenas em desenvolvimento', () => {
    const dev = politicaCsp('N', { upgradeInsecure: false, ehDev: true });
    const prod = politicaCsp('N', { upgradeInsecure: false, ehDev: false });

    // HMR/react-refresh precisam de eval em dev; em produção é vetor de ataque.
    expect(dev).toContain(`'unsafe-eval'`);
    expect(prod).not.toContain('unsafe-eval');
  });
});

describe('cspEnforce e o nome do header de resposta', () => {
  it('sem CSP_ENFORCE, a resposta sai em Report-Only (default seguro)', () => {
    // `beforeEach` já removeu a var: o default é o passo conservador.
    const ligado = cspEnforce();
    const nomeResposta = nomeHeaderCspResposta();

    expect(ligado).toBe(false);
    expect(nomeResposta).toBe('Content-Security-Policy-Report-Only');
  });

  it('com CSP_ENFORCE=true, a resposta passa a bloquear (enforcing)', () => {
    env.CSP_ENFORCE = 'true';

    const ligado = cspEnforce();
    const nomeResposta = nomeHeaderCspResposta();

    // Virar o interruptor troca o NOME do header de resposta — é o rollback de
    // uma linha que a Fase E documenta.
    expect(ligado).toBe(true);
    expect(nomeResposta).toBe('Content-Security-Policy');
  });

  it('o header de requisição é sempre enforcing, qualquer que seja CSP_ENFORCE', () => {
    // É desse header que o Next extrai o nonce; ele nunca vira Report-Only, senão
    // o nonce dos inline scripts do App Router deixaria de ser aplicado.
    expect(NOME_HEADER_CSP_REQ).toBe('Content-Security-Policy');

    env.CSP_ENFORCE = 'true';
    expect(NOME_HEADER_CSP_REQ).toBe('Content-Security-Policy');
  });
});

describe('perfilHttps — deriva de CSP_UPGRADE_INSECURE, não de NODE_ENV', () => {
  it('com NODE_ENV=production e sem a var, continua false (perfil E10 é production+HTTP)', () => {
    // O perfil de produção decidido na E10 é HTTP simples atrás do proxy; derivar
    // o upgrade de `NODE_ENV` quebraria justamente esse cenário. Só a var manda.
    env.NODE_ENV = 'production';

    const resultado = perfilHttps();

    expect(resultado).toBe(false);
  });

  it('com CSP_UPGRADE_INSECURE=true, é true', () => {
    env.CSP_UPGRADE_INSECURE = 'true';

    const resultado = perfilHttps();

    expect(resultado).toBe(true);
  });
});
