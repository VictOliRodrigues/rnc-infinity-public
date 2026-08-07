import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

import { Papel } from '@rnc/core';
import { prisma } from '@rnc/db';

import { criarAssinador } from '@/lib/sessao-token';
import { lerSessao } from '@/lib/sessao';

/**
 * Testes TDD da revogação de sessão em `lerSessao` (@rnc/web, lib/sessao) —
 * Fase B (endurecimento para exposição pública).
 *
 * `lerSessao` já relê papel/`ativo` do banco a cada request (E2). A Fase B lhe dá
 * DUAS recusas novas, além da expiração por inatividade que permanece:
 *
 * - **Revogação na troca de senha.** Um token cujo `iat` (emissão) é anterior a
 *   `usuario.senhaAlteradaEm` foi emitido com a senha ANTIGA e não vale mais:
 *   trocar a senha invalida as sessões abertas. `iat < senhaAlteradaEm` → `null`.
 * - **Teto absoluto de sessão.** A renovação deslizante (middleware) preserva o
 *   `iat` de ORIGEM e só empurra o `exp`; passado o teto absoluto (12–24h desde a
 *   origem), a sessão é recusada mesmo com `exp` fresco — reautenticar. `iat` de
 *   origem velho demais → `null`.
 *
 * Determinismo: o "agora" é congelado com fake timers, e os tokens são forjados
 * com `iat`/`exp` explícitos relativos a ele — é a única forma de simular um
 * token com `exp` renovado (fresco) e `iat` de origem antigo, que é exatamente o
 * que o teto absoluto precisa distinguir da expiração por inatividade.
 */

const { armazemCookies } = vi.hoisted(() => {
  // Roda antes dos imports: `lib/sessao-token` monta o assinador do processo a
  // partir de `SESSION_SECRET`, e o Vitest não carrega o `.env` do monorepo. 33
  // caracteres — acima do piso de 32 (Fase A). Modo inseguro no ambiente de
  // teste: o cookie de sessão se chama `rnc_sessao`.
  process.env.SESSION_SECRET = 'segredo-de-sessao-para-teste-0001';
  process.env.SESSION_COOKIE_SECURE = 'false';

  let token: string | null = null;

  return {
    armazemCookies: {
      // O nome exato do cookie é DERIVADO do modo secure (Fase A); no modo
      // inseguro do teste é `rnc_sessao`. Este armazém devolve o token de sessão
      // registrado independentemente do nome pedido, para o caso focar na
      // revogação, não no nome do cookie.
      get(_nome: string): { value: string } | undefined {
        return token === null ? undefined : { value: token };
      },
      definirToken(valor: string | null): void {
        token = valor;
      },
    },
  };
});

vi.mock('next/headers', () => ({
  cookies: async () => armazemCookies,
}));

vi.mock('@rnc/db', async () => {
  const { createPrismaMock } = await import('@rnc/db/test/prisma-mock');
  return { prisma: createPrismaMock() };
});

type DelegateMock = { findUnique: Mock };

const usuarioDb = prisma.usuario as unknown as DelegateMock;

/** O mesmo segredo do assinador do processo — para forjar tokens que ele valida. */
const assinador = criarAssinador(process.env.SESSION_SECRET as string);

/** Instante congelado: 21/07/2026 12:00 em São Paulo (15:00 UTC). */
const AGORA = new Date('2026-07-21T15:00:00.000Z');
const HORA = 60 * 60 * 1000;

/** O usuário como o banco o devolve para `lerSessao` — inclui `senhaAlteradaEm`. */
function usuario(dados: { senhaAlteradaEm?: Date | null } = {}) {
  return {
    id: 'u-1',
    username: 'jsilva',
    nome: 'João Silva',
    papel: Papel.COMUM,
    setorId: 's-producao',
    ativo: true,
    precisaTrocarSenha: false,
    senhaAlteradaEm: dados.senhaAlteradaEm ?? null,
  };
}

/**
 * Forja o cookie de sessão com `iat`/`exp` controlados e devolve o `iat` usado.
 * `exp` fica sempre no futuro relativo a `AGORA`, para isolar a recusa por
 * revogação/teto da recusa por inatividade (que tem cobertura própria em
 * `sessao-token.test.ts`).
 */
async function comToken(iat: number, exp = AGORA.getTime() + 7 * HORA): Promise<number> {
  const token = await assinador.assinar({ sub: 'u-1', iat, exp });
  armazemCookies.definirToken(token);
  return iat;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  armazemCookies.definirToken(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('lerSessao — revogação na troca de senha', () => {
  it('recusa token emitido ANTES da troca de senha (iat < senhaAlteradaEm)', async () => {
    // Token emitido 1h atrás; a senha foi trocada 30min atrás (depois da emissão).
    await comToken(AGORA.getTime() - 1 * HORA);
    usuarioDb.findUnique.mockResolvedValue(
      usuario({ senhaAlteradaEm: new Date(AGORA.getTime() - 30 * 60 * 1000) }),
    );

    // O cookie ainda está dentro da validade, mas a troca de senha o invalidou.
    await expect(lerSessao()).resolves.toBeNull();
  });

  it('aceita token emitido DEPOIS da troca de senha', async () => {
    // Token emitido 10min atrás; a senha foi trocada 30min atrás (antes da emissão).
    await comToken(AGORA.getTime() - 10 * 60 * 1000);
    const linha = usuario({ senhaAlteradaEm: new Date(AGORA.getTime() - 30 * 60 * 1000) });
    usuarioDb.findUnique.mockResolvedValue(linha);

    const sessao = await lerSessao();

    // Emitido depois da troca e dentro do teto: sessão válida. Controle positivo
    // que prova que o `null` do caso anterior veio da revogação, não de outra causa.
    expect(sessao).not.toBeNull();
    expect(sessao?.id).toBe('u-1');
    expect(sessao?.papel).toBe(Papel.COMUM);
  });

  it('aceita sessão de usuário que nunca trocou a senha (senhaAlteradaEm null)', async () => {
    await comToken(AGORA.getTime() - 10 * 60 * 1000);
    usuarioDb.findUnique.mockResolvedValue(usuario({ senhaAlteradaEm: null }));

    // Sem carimbo de troca, não há o que revogar: a comparação não pode derrubar
    // quem nunca trocou a senha.
    await expect(lerSessao()).resolves.not.toBeNull();
  });
});

describe('lerSessao — teto absoluto de sessão', () => {
  it('recusa token cujo iat de origem passou do teto absoluto', async () => {
    // `iat` de origem 25h atrás — além de qualquer teto em 12..24h — mas com `exp`
    // fresco (renovado pela navegação deslizante). É a combinação que só o teto
    // absoluto pega: a inatividade não, porque `exp` está no futuro.
    await comToken(AGORA.getTime() - 25 * HORA, AGORA.getTime() + 7 * HORA);
    usuarioDb.findUnique.mockResolvedValue(usuario({ senhaAlteradaEm: null }));

    await expect(lerSessao()).resolves.toBeNull();
  });

  it('aceita token com iat de origem recente e exp válido', async () => {
    await comToken(AGORA.getTime() - 2 * HORA, AGORA.getTime() + 7 * HORA);
    usuarioDb.findUnique.mockResolvedValue(usuario({ senhaAlteradaEm: null }));

    // Origem recente, dentro do teto: sessão válida — o controle positivo do teto.
    await expect(lerSessao()).resolves.not.toBeNull();
  });
});
