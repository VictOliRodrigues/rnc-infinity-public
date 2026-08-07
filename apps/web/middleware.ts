import { NextResponse, type NextRequest } from 'next/server';

import { expiraEm } from '@rnc/core';

import {
  NOME_HEADER_CSP_REQ,
  nomeHeaderCspResposta,
  perfilHttps,
  politicaCsp,
} from '@/lib/csp';
import {
  assinadorSessao,
  nomeCookieSessao,
  opcoesCookieSessao,
} from '@/lib/sessao-token';

/**
 * Proteção de rotas, renovação da sessão e cabeçalho de CSP (T2.2 + endurecimento
 * para exposição pública).
 *
 * Faz quatro coisas, e só quatro:
 *
 * 1. **Barra quem não tem sessão** — manda para `/login?destino=…` guardando
 *    para onde a pessoa queria ir.
 * 2. **Renovação deslizante** — reemite o cookie com `exp = agora + 8h` a cada
 *    navegação. É aqui e não em `exigirSessao()` porque Server Components não
 *    podem gravar cookie no App Router; middleware e server actions podem. É o
 *    que faz a expiração ser por INATIVIDADE (escopo §9), não por idade.
 * 3. **Tira de `/login` quem já entrou.**
 * 4. **Emite a Content-Security-Policy com nonce** (de `lib/csp`), com o corte
 *    Report-Only↔enforcing governado por `CSP_ENFORCE`.
 *
 * O que ele **não** faz: decidir permissão por papel. A checagem aqui é
 * *otimista* — "existe cookie válido?" — porque o token não carrega papel de
 * propósito (ver `lib/sessao-token.ts`). O guarda autoritativo é
 * `exigirPapelNaSessao` no layout/página/action, com o papel lido do banco.
 *
 * Roda no runtime Edge: nada de Prisma nem `next/headers` aqui dentro, só o
 * assinador sobre Web Crypto e o nonce sobre `crypto`.
 */

/** Única rota pública da aplicação (escopo §5.1: sem cadastro, sem recuperação). */
const ROTA_LOGIN = '/login';

// A CSP (política, corte enforce/Report-Only e o gate de HTTPS) mora em
// `lib/csp.ts` — extraída daqui na Fase E-3 para ser pura e testável. Este
// arquivo só a APLICA: monta a política com o nonce da requisição, põe o header
// de requisição (sempre enforcing — é dele que o Next tira o nonce) e o de
// resposta com o NOME escolhido por `CSP_ENFORCE` (Report-Only por padrão,
// enforcing quando ligado). `upgrade-insecure-requests` entra só quando
// `CSP_UPGRADE_INSECURE` liga o perfil HTTPS.

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const ehTelaDeLogin = pathname === ROTA_LOGIN;
  const nomeCookie = nomeCookieSessao();

  // Um nonce por requisição. `crypto.randomUUID`/`btoa` existem no Edge.
  const nonce = btoa(crypto.randomUUID());
  const csp = politicaCsp(nonce, {
    upgradeInsecure: perfilHttps(),
    ehDev: process.env.NODE_ENV === 'development',
  });
  // Nome do header de RESPOSTA escolhido por `CSP_ENFORCE` (Report-Only por
  // padrão). O de REQUISIÇÃO é sempre enforcing (`NOME_HEADER_CSP_REQ`).
  const nomeHeaderResp = nomeHeaderCspResposta();

  // Cabeçalhos repassados ao render: o Next lê o nonce do `Content-Security-Policy`
  // da requisição e o injeta nos seus scripts; `x-nonce` fica disponível para
  // qualquer Server Component que precise marcar um <script> próprio.
  const headersRequisicao = new Headers(request.headers);
  headersRequisicao.set('x-nonce', nonce);
  headersRequisicao.set(NOME_HEADER_CSP_REQ, csp);

  /** Aplica a CSP na resposta (nome por `CSP_ENFORCE`) e repassa o nonce ao render. */
  function proximo(): NextResponse {
    const resposta = NextResponse.next({ request: { headers: headersRequisicao } });
    resposta.headers.set(nomeHeaderResp, csp);
    return resposta;
  }

  const token = request.cookies.get(nomeCookie)?.value;
  const agora = new Date();
  const payload = token ? await assinadorSessao().verificar(token, agora) : null;

  if (!payload) {
    if (ehTelaDeLogin) return proximo();

    const destino = request.nextUrl.clone();
    destino.pathname = ROTA_LOGIN;
    destino.search = '';
    destino.searchParams.set('destino', `${pathname}${search}`);

    const resposta = NextResponse.redirect(destino);
    resposta.headers.set(nomeHeaderResp, csp);
    // Cookie presente porém inválido (vencido ou adulterado): limpa, senão o
    // navegador o reenvia a cada navegação até a data de expiração dele.
    if (token) resposta.cookies.delete(nomeCookie);
    return resposta;
  }

  if (ehTelaDeLogin) {
    const inicio = request.nextUrl.clone();
    inicio.pathname = '/';
    inicio.search = '';
    const resposta = NextResponse.redirect(inicio);
    resposta.headers.set(nomeHeaderResp, csp);
    return resposta;
  }

  const resposta = proximo();
  const renovado = await assinadorSessao().assinar({
    sub: payload.sub,
    // PRESERVA o `iat` de ORIGEM — só empurra o `exp`. A renovação é por
    // inatividade (§9); a idade da sessão (o `iat` original) tem de sobreviver a
    // ela, senão o teto absoluto de `lib/sessao` nunca dispararia para quem
    // navega sempre — o `iat` viraria "agora" a cada passo.
    iat: payload.iat,
    exp: expiraEm(agora).getTime(),
  });
  resposta.cookies.set(nomeCookie, renovado, opcoesCookieSessao());
  return resposta;
}

export const config = {
  // Tudo passa pelo middleware, menos o que nunca depende de sessão: assets do
  // build, imagens otimizadas e arquivos estáticos. Rodar em cada `.png` só
  // gastaria CPU reassinando token.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)',
  ],
};
