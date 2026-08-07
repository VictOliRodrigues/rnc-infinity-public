import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dirAtual = path.dirname(fileURLToPath(import.meta.url));

/**
 * Cabeçalhos de segurança ESTÁTICOS (iguais em toda resposta).
 *
 * A Content-Security-Policy NÃO entra aqui: ela carrega um nonce por requisição
 * e é emitida no `middleware.ts`. Estes são os que não dependem do request.
 *
 * `Strict-Transport-Security` só tem efeito sobre HTTPS — o navegador IGNORA um
 * HSTS recebido por HTTP —, então emiti-lo é inócuo no perfil LAN/HTTP e correto
 * no perfil VPS público. Sem `preload` de propósito: é um compromisso difícil de
 * reverter e a lista de preload é decisão de operação (Fase F), não de código.
 */
const CABECALHOS_SEGURANCA = [
  // 2 anos; cobre subdomínios. Só vale sob HTTPS (ignorado sobre HTTP).
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  // Impede o navegador de "adivinhar" o tipo de conteúdo (MIME sniffing).
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Anti-enquadramento clássico; a CSP `frame-ancestors 'none'` é o par moderno.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Desliga APIs de dispositivo que a app não usa.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  // App 100% autenticada: não deve ser indexada por buscador nenhum.
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
];

/**
 * Origens permitidas para server actions no perfil público (Fase E-4).
 *
 * Espelha `lib/config-server-actions.ts` (o alvo testado): o `.mjs` não importa
 * `.ts` no build do Next, então a lógica trivial de CSV é repetida aqui. CSV do
 * `ALLOWED_ORIGINS` → lista aparada, sem vazios; ausente → `[]`.
 */
function origensPermitidas(raw) {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origem) => origem.trim())
    .filter((origem) => origem !== '');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Não anunciar a stack: remove o header `X-Powered-By: Next.js`.
  poweredByHeader: false,
  // Endurecimento das server actions para exposição pública (Fase E-4):
  // - `allowedOrigins`: origens ADICIONAIS que podem POSTar server actions, além
  //   da same-origin (que o Next sempre aceita). Vazia no perfil LAN; no VPS
  //   recebe o domínio público quando o proxy faz o `Host`/`X-Forwarded-Host`
  //   divergir da origem. É defesa contra CSRF cross-site.
  // - `bodySizeLimit`: teto do corpo de uma action; a app não sobe arquivo.
  experimental: {
    serverActions: {
      bodySizeLimit: '1mb',
      allowedOrigins: origensPermitidas(process.env.ALLOWED_ORIGINS),
    },
  },
  async headers() {
    return [{ source: '/:path*', headers: CABECALHOS_SEGURANCA }];
  },
  // Build enxuto para o contêiner: emite `.next/standalone` com um servidor
  // Node mínimo (`server.js`) e só as dependências realmente usadas, traçadas
  // pelo Next. Ver docker/Dockerfile.web (estágio runner).
  output: 'standalone',
  // Monorepo pnpm: a raiz de tracing precisa ser a raiz do workspace para o
  // standalone incluir os pacotes internos (@rnc/core, @rnc/db) e o client do
  // Prisma, que vivem fora de apps/web.
  outputFileTracingRoot: path.join(dirAtual, '../../'),
  // Pacotes do workspace são TypeScript não pré-buildado; o Next os transpila.
  transpilePackages: ['@rnc/core', '@rnc/db'],
  // Dois pacotes ficam fora do bundle do servidor, por motivos DIFERENTES:
  //
  // - `@node-rs/argon2` é um binding NATIVO (.node): o bundler não consegue
  //   empacotá-lo. Mantê-lo externo faz o servidor carregá-lo via `require` em
  //   tempo de execução — é o hash de senha do login e da assinatura (§8).
  // - `@react-pdf/renderer` (E9) não é nativo: ele carrega o **Yoga em WASM** e
  //   resolve fontes por `require` dinâmico. Empacotá-lo compila sem erro e
  //   quebra na PRIMEIRA renderização, em produção — o sintoma aparece quando
  //   alguém clica em "Exportar PDF", não no build. É geração no servidor (§8),
  //   então o runtime da rota é `nodejs`, nunca Edge.
  serverExternalPackages: ['@node-rs/argon2', '@react-pdf/renderer'],
};

export default nextConfig;
