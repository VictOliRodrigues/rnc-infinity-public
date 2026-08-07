/**
 * Token de sessão — assinatura e verificação HMAC-SHA256 (T2.1).
 *
 * O cookie `rnc_sessao` carrega APENAS `{ sub, iat, exp }`. Papel, setor e
 * `ativo` não vão no token: são lidos do banco em `exigirSessao()`. É uma
 * decisão deliberada — assim inativar um usuário ou rebaixar um RGQ (E3) vale
 * no request seguinte, e não em até 8 horas. O custo é uma consulta por request
 * autenticado, irrelevante no volume de uma rede local.
 *
 * Implementado sobre **Web Crypto** (`crypto.subtle`) e não sobre `node:crypto`
 * porque o `middleware.ts` roda no runtime Edge, onde `node:crypto` não existe.
 * O mesmo módulo serve middleware (Edge) e server actions (Node).
 *
 * `verificar` **nunca lança**: assinatura inválida, segredo errado, string
 * corrompida e token vencido devolvem `null`. Ele roda a cada navegação — um
 * cookie corrompido não pode derrubar o site. Quem lança é `criarAssinador`, e
 * só na configuração: falhar no boot vale mais do que servir sessões assinadas
 * com um segredo trivial.
 */

import { DURACAO_SESSAO_MS, sessaoExpirada } from '@rnc/core';

/**
 * Mínimo aceito para o `SESSION_SECRET`, em caracteres.
 *
 * Subiu de 16 para 32 no endurecimento para exposição pública (VPS + Coolify +
 * HTTPS): com a aplicação na internet, o segredo do HMAC passa a ser alvo de
 * força bruta offline se um token vazar. 32 caracteres aleatórios é o piso
 * razoável — a checagem é no boot, então um segredo curto falha explícito em vez
 * de servir sessões fracas.
 */
export const TAMANHO_MINIMO_SEGREDO = 32;

/**
 * Nome-base do cookie de sessão (perfil inseguro / LAN HTTP).
 *
 * Ele e as funções abaixo moram NESTE módulo, e não em `lib/sessao.ts`, por uma
 * razão de runtime: o `middleware.ts` roda no Edge e precisa deles para reemitir
 * o cookie, mas `lib/sessao.ts` importa o Prisma e `next/headers`, que não
 * existem no Edge. Este arquivo é a fronteira comum aos dois runtimes.
 * `lib/sessao.ts` reexporta o nome para quem já o consome de lá.
 *
 * **O nome efetivo do cookie sai de `nomeCookieSessao()`**, não desta constante:
 * no modo seguro ele ganha o prefixo `__Host-`. Quem grava, lê ou apaga o cookie
 * (login, `lerSessao`, logout e o middleware) usa a função, nunca a constante
 * direto — senão o nome de escrita divergiria do de leitura em produção.
 */
export const NOME_COOKIE_SESSAO = 'rnc_sessao';

/**
 * O cookie de sessão deve ser `Secure`?
 *
 * `SESSION_COOKIE_SECURE === 'true'` liga explicitamente (é como se habilita o
 * HTTPS na LAN). **Fail-safe:** `NODE_ENV === 'production'` liga sozinho, mesmo
 * sem a variável — na internet, a ausência de configuração NÃO pode significar
 * cookie sem `Secure`. No perfil dev/LAN HTTP (T10.2), sem produção e sem a
 * variável, continua `false`: sobre HTTP o `Secure` faria o navegador descartar
 * o cookie **em silêncio** e quebraria o login sem mensagem de erro nenhuma —
 * por isso a ordem de virada é HTTPS no proxy primeiro, variável depois.
 *
 * `opcoesCookieSessao().secure` e `nomeCookieSessao()` derivam desta função para
 * nunca discordarem entre si: `__Host-` exige `Secure`, e um cookie `__Host-`
 * sem `Secure` seria descartado pelo navegador.
 */
export function ehCookieSeguro(): boolean {
  return (
    process.env.SESSION_COOKIE_SECURE === 'true' ||
    process.env.NODE_ENV === 'production'
  );
}

/**
 * Nome efetivo do cookie de sessão, derivado do modo seguro.
 *
 * `__Host-rnc_sessao` quando seguro, `rnc_sessao` quando não. O prefixo
 * `__Host-` é uma trava do navegador: só aceita o cookie com `Secure`, `Path=/`
 * e **sem** `Domain`, e o recusa sobre HTTP. Por isso o nome acompanha o modo —
 * ligar `__Host-` sem `Secure` faria o cookie ser descartado silenciosamente.
 */
export function nomeCookieSessao(): string {
  return ehCookieSeguro() ? `__Host-${NOME_COOKIE_SESSAO}` : NOME_COOKIE_SESSAO;
}

/**
 * Opções do cookie de sessão.
 *
 * `secure` deriva de {@link ehCookieSeguro} — não é fixo nem lê a variável direto,
 * para acompanhar o mesmo fail-safe de produção que governa o nome `__Host-`.
 */
export function opcoesCookieSessao() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: ehCookieSeguro(),
    path: '/',
    maxAge: Math.floor(DURACAO_SESSAO_MS / 1000),
  };
}

/** Conteúdo do token. Nada além disto trafega no cookie. */
export type PayloadSessao = {
  sub: string;
  iat: number;
  exp: number;
};

const codificador = new TextEncoder();
const decodificador = new TextDecoder();

function base64UrlDeBytes(bytes: Uint8Array): string {
  let binario = '';
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesDeBase64Url(texto: string): Uint8Array {
  const base64 = texto.replace(/-/g, '+').replace(/_/g, '/');
  const preenchido = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binario = atob(preenchido); // lança em entrada inválida — tratado no `verificar`
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) {
    bytes[i] = binario.charCodeAt(i);
  }
  return bytes;
}

/**
 * Compara em tempo constante em relação ao CONTEÚDO.
 *
 * Um `===` sai no primeiro byte diferente e, em tese, deixa medir quanto do
 * prefixo da assinatura foi acertado. O custo de fazer certo aqui é nenhum.
 */
function iguaisEmTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i += 1) {
    diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diferenca === 0;
}

function ehPayloadValido(valor: unknown): valor is PayloadSessao {
  if (typeof valor !== 'object' || valor === null) return false;
  const candidato = valor as Record<string, unknown>;
  return (
    typeof candidato.sub === 'string' &&
    candidato.sub !== '' &&
    typeof candidato.iat === 'number' &&
    typeof candidato.exp === 'number'
  );
}

export type AssinadorSessao = {
  assinar(payload: PayloadSessao): Promise<string>;
  verificar(token: string, agora: Date): Promise<PayloadSessao | null>;
};

/**
 * Cria um assinador a partir de um segredo.
 *
 * Fábrica (e não só a instância de módulo) para que o teste consiga exercitar
 * dois segredos distintos e provar que um não valida o token do outro.
 *
 * @throws Se o segredo tiver menos de {@link TAMANHO_MINIMO_SEGREDO} caracteres.
 */
export function criarAssinador(segredo: string): AssinadorSessao {
  if (typeof segredo !== 'string' || segredo.length < TAMANHO_MINIMO_SEGREDO) {
    throw new Error(
      `SESSION_SECRET ausente ou curto demais: são necessários ao menos ` +
        `${TAMANHO_MINIMO_SEGREDO} caracteres. Gere um valor aleatório forte ` +
        `no .env antes de subir a aplicação.`,
    );
  }

  // A chave é importada uma vez e reaproveitada — `importKey` a cada request
  // seria desperdício puro no middleware.
  let chaveImportada: Promise<CryptoKey> | null = null;

  function chave(): Promise<CryptoKey> {
    chaveImportada ??= crypto.subtle.importKey(
      'raw',
      codificador.encode(segredo),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    return chaveImportada;
  }

  async function assinaturaDe(payloadCodificado: string): Promise<string> {
    const bytes = await crypto.subtle.sign(
      'HMAC',
      await chave(),
      codificador.encode(payloadCodificado),
    );
    return base64UrlDeBytes(new Uint8Array(bytes));
  }

  return {
    async assinar(payload: PayloadSessao): Promise<string> {
      const payloadCodificado = base64UrlDeBytes(
        codificador.encode(JSON.stringify(payload)),
      );
      return `${payloadCodificado}.${await assinaturaDe(payloadCodificado)}`;
    },

    async verificar(token: string, agora: Date): Promise<PayloadSessao | null> {
      try {
        const partes = token.split('.');
        if (partes.length !== 2) return null;

        const payloadCodificado = partes[0];
        const assinaturaRecebida = partes[1];
        if (!payloadCodificado || !assinaturaRecebida) return null;

        // Confere a assinatura ANTES de decodificar o payload: nada que o
        // atacante controla é interpretado sem passar pelo HMAC primeiro.
        const assinaturaEsperada = await assinaturaDe(payloadCodificado);
        if (!iguaisEmTempoConstante(assinaturaRecebida, assinaturaEsperada)) {
          return null;
        }

        const payload: unknown = JSON.parse(
          decodificador.decode(bytesDeBase64Url(payloadCodificado)),
        );
        if (!ehPayloadValido(payload)) return null;

        // A regra dos 8h (e "vencimento em ponto já expirou") mora no core.
        if (sessaoExpirada(payload.exp, agora)) return null;

        return payload;
      } catch {
        // base64 corrompido, JSON inválido, qualquer coisa: sessão não vale.
        return null;
      }
    },
  };
}

let instancia: AssinadorSessao | null = null;

/**
 * Assinador do processo, a partir de `SESSION_SECRET`.
 *
 * Preguiçoso de propósito: o middleware e as actions o pegam sob demanda, então
 * a falha de configuração aparece no primeiro request (com mensagem clara) em
 * vez de estourar durante a coleta de módulos, onde o rastro é ilegível.
 */
export function assinadorSessao(): AssinadorSessao {
  instancia ??= criarAssinador(process.env.SESSION_SECRET ?? '');
  return instancia;
}
