/**
 * Config de `serverActions` — origens permitidas e limite de corpo
 * (endurecimento T10.5 · Fase E-4).
 *
 * Para exposição pública, `next.config.mjs` passa a fixar
 * `experimental.serverActions.{ bodySizeLimit, allowedOrigins }`. A lógica de
 * origens mora **aqui** — módulo pequeno e PURO — para ser testável em `node`
 * sem avaliar o `next.config.mjs` inteiro (que resolve caminhos e não é alvo de
 * teste). O `.mjs` **espelha** esta mesma lógica trivial (ESM `.mjs` não importa
 * `.ts` em tempo de build do Next); o **contrato** é este helper.
 *
 * - `origensPermitidas(raw)` — CSV do `ALLOWED_ORIGINS` vira lista aparada, sem
 *   vazios; ausente/vazio → `[]` (nenhuma origem cross-site adicional liberada).
 * - `serverActionsConfig(env)` — `bodySizeLimit` fixo em `'1mb'` (teto do corpo
 *   de uma server action; a app não recebe upload) e `allowedOrigins` do ambiente.
 */

/** Limite de corpo de uma server action. A app não sobe arquivo — 1 MB sobra. */
export const BODY_SIZE_LIMIT = '1mb';

/** CSV do `ALLOWED_ORIGINS` → lista aparada, sem vazios. Ausente/vazio → `[]`. */
export function origensPermitidas(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origem) => origem.trim())
    .filter((origem) => origem !== '');
}

export type ConfigServerActions = {
  bodySizeLimit: string;
  allowedOrigins: string[];
};

/**
 * Monta o bloco `experimental.serverActions` a partir do ambiente.
 *
 * `allowedOrigins` é uma lista ADICIONAL de origens seguras além da same-origin
 * (que o Next sempre aceita): vazia no perfil LAN, e no VPS recebe o domínio
 * público quando o `Host`/`X-Forwarded-Host` do proxy diverge da origem.
 */
export function serverActionsConfig(env: { ALLOWED_ORIGINS?: string }): ConfigServerActions {
  return {
    bodySizeLimit: BODY_SIZE_LIMIT,
    allowedOrigins: origensPermitidas(env.ALLOWED_ORIGINS),
  };
}
