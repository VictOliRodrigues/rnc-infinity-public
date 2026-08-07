/**
 * Content-Security-Policy — política pura e os interruptores por ambiente
 * (endurecimento T10.5 · Fase E-3).
 *
 * Extraída do `middleware.ts` (onde estava inline) para um módulo PURO e
 * testável. O middleware roda no **Edge**, então nada aqui pode tocar Prisma,
 * `node:*` ou `next/headers` — só `process.env` (que o Edge expõe) e string.
 *
 * Três controles, cada um com um motivo:
 *
 * - `politicaCsp(nonce, { upgradeInsecure, ehDev })` é a política em si, e é
 *   **pura**: `ehDev` e `upgradeInsecure` chegam por PARÂMETRO, não de
 *   `process.env`. Isso a torna testável sem mexer no ambiente e mantém a decisão
 *   de perfil com quem chama (o middleware), num lugar só.
 * - `cspEnforce()` governa o corte "reporta → bloqueia" por `CSP_ENFORCE`
 *   (default **Report-Only**). Virar o bloqueio é `CSP_ENFORCE=true` — rollback
 *   de uma variável, sem novo build, depois de confirmar que nenhum inline script
 *   legítimo do App Router é acusado. O `nomeHeaderCspResposta()` traduz o corte
 *   no NOME do header de resposta.
 * - `perfilHttps()` governa `upgrade-insecure-requests` por `CSP_UPGRADE_INSECURE`,
 *   e é um **gate próprio** — deliberadamente NÃO reusa `ehCookieSeguro()` nem
 *   `NODE_ENV`. O perfil de produção decidido na E10 é production + HTTP simples
 *   atrás do proxy; derivar o upgrade de `NODE_ENV=production` promoveria
 *   subrecursos same-origin a `https` inexistente e quebraria esse cenário. Só a
 *   variável liga.
 *
 * O header de REQUISIÇÃO é SEMPRE enforcing (`Content-Security-Policy`): é dele
 * que o Next extrai o nonce (`getScriptNonceFromHeader` lê o `script-src`) e o
 * aplica aos próprios inline scripts. Só o header de RESPOSTA muda de nome.
 */

/** Header de REQUISIÇÃO — SEMPRE enforcing. É dele que o Next extrai o nonce. */
export const NOME_HEADER_CSP_REQ = 'Content-Security-Policy';

/** Header de RESPOSTA no modo enforcing (o navegador bloqueia a violação). */
export const NOME_HEADER_CSP_RESP_ENFORCE = 'Content-Security-Policy';

/** Header de RESPOSTA no modo Report-Only (o navegador só reporta). */
export const NOME_HEADER_CSP_RESP_REPORT = 'Content-Security-Policy-Report-Only';

/**
 * A resposta bloqueia (enforce) quando `CSP_ENFORCE=true`; senão, só reporta.
 * Default conservador: Report-Only.
 *
 * A leitura de `process.env.CSP_ENFORCE` é ESTÁTICA (não `process.env[nome]`
 * dinâmico) de propósito: só assim o valor chega ao bundle do Edge, onde o
 * middleware roda — acesso por chave computada não é analisável e voltaria
 * `undefined` em produção.
 */
export function cspEnforce(): boolean {
  return process.env.CSP_ENFORCE === 'true';
}

/** O nome do header de RESPOSTA, escolhido por `cspEnforce()`. */
export function nomeHeaderCspResposta(): string {
  return cspEnforce() ? NOME_HEADER_CSP_RESP_ENFORCE : NOME_HEADER_CSP_RESP_REPORT;
}

/**
 * Perfil HTTPS — liga `upgrade-insecure-requests`. Gate próprio por
 * `CSP_UPGRADE_INSECURE`, NUNCA derivado de `NODE_ENV`. Leitura estática (ver
 * `cspEnforce` sobre o porquê).
 */
export function perfilHttps(): boolean {
  return process.env.CSP_UPGRADE_INSECURE === 'true';
}

export type OpcoesCsp = {
  /** Adiciona `upgrade-insecure-requests` — só no perfil HTTPS (`perfilHttps()`). */
  upgradeInsecure: boolean;
  /** Adiciona `'unsafe-eval'` ao `script-src` (HMR/react-refresh do dev). */
  ehDev: boolean;
};

/**
 * Monta a string da política. **Pura**: não lê `process.env`.
 *
 * Diretivas do App Router com nonce: `'strict-dynamic'` + nonce é o padrão
 * suportado — o script marcado carrega os demais. `'unsafe-eval'` entra só em
 * dev; em produção é vetor de ataque. `upgrade-insecure-requests` entra só no
 * perfil HTTPS.
 */
export function politicaCsp(nonce: string, opcoes: OpcoesCsp): string {
  const { upgradeInsecure, ehDev } = opcoes;

  const diretivas = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${ehDev ? " 'unsafe-eval'" : ''}`,
    // Estilos inline do Tailwind/shadcn: `'unsafe-inline'` em vez de nonce para
    // a política ser viável sem marcar cada `<style>` injetado.
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    `connect-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ];

  if (upgradeInsecure) diretivas.push('upgrade-insecure-requests');

  return diretivas.join('; ');
}
