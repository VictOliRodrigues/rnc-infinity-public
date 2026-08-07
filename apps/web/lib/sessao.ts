/**
 * Ciclo de vida da sessão (T2.1 e T2.2) — servidor apenas.
 *
 * O cookie `rnc_sessao` é `httpOnly` (escopo §8) e assinado (`lib/sessao-token`).
 * Ele diz apenas QUEM é o usuário; TUDO o que autoriza — papel, setor, `ativo`,
 * `precisaTrocarSenha` — é lido do banco a cada request. Essa é a decisão
 * central de E2: privilégio revogado (E3 inativa ou rebaixa alguém) para de
 * valer no request seguinte, não em até 8 horas.
 *
 * `senhaHash` **nunca** entra no `select`. O hash só é lido onde é
 * indispensável — `lib/assinatura.ts` e a action de login — e nunca sai de lá.
 *
 * A expiração é por **inatividade**: quem reemite o cookie com prazo novo a
 * cada navegação é o `middleware.ts` (renovação deslizante), porque Server
 * Components não podem gravar cookie no App Router. Este módulo só lê.
 */

import { cookies } from 'next/headers';

import { prisma } from '@rnc/db';
import { exigirPapel, expiraEm, type Papel, type UsuarioSessao } from '@rnc/core';

import {
  NOME_COOKIE_SESSAO,
  assinadorSessao,
  nomeCookieSessao,
  opcoesCookieSessao,
} from './sessao-token';

// Reexportados por conveniência de quem já trabalha com a sessão: a definição
// vive em `sessao-token.ts` porque o middleware (Edge) também precisa dela e
// não pode importar este módulo, que carrega o Prisma. `NOME_COOKIE_SESSAO` é o
// nome-base (perfil inseguro); o nome EFETIVO usado para gravar/ler/apagar sai
// de `nomeCookieSessao()`, que ganha o prefixo `__Host-` no modo seguro.
export { NOME_COOKIE_SESSAO, nomeCookieSessao, opcoesCookieSessao };

/**
 * O usuário logado, como o servidor o enxerga.
 *
 * `precisaTrocarSenha` acompanha a sessão porque o shell autenticado
 * (`app/(app)/layout.tsx`) precisa desviar para `/trocar-senha` antes de
 * mostrar qualquer tela (escopo §5.1). Não faz parte de `UsuarioSessao` porque
 * não é dado de domínio — é estado de conta.
 */
export type SessaoAtual = UsuarioSessao & { precisaTrocarSenha: boolean };

/**
 * Teto absoluto da sessão, em milissegundos.
 *
 * A expiração de 8h é por **inatividade** (o middleware empurra o `exp` a cada
 * navegação). Este teto é o limite da IDADE da sessão: passadas 24h do `iat` de
 * ORIGEM, reautenticar — mesmo com `exp` fresco. Fecha a sessão eterna de quem
 * nunca fica 8h sem navegar. Para o teto valer, o middleware **preserva o `iat`
 * de origem** na renovação deslizante (só empurra o `exp`).
 */
export const TETO_ABSOLUTO_SESSAO_MS = 24 * 60 * 60 * 1000;

/** Não há sessão válida. Distinta de `ErroAutorizacao` (papel insuficiente). */
export class ErroNaoAutenticado extends Error {
  constructor(mensagem = 'Sessão expirada ou inexistente. Entre novamente.') {
    super(mensagem);
    this.name = 'ErroNaoAutenticado';
  }
}

/** Emite o token de sessão para um usuário e grava o cookie. */
export async function criarSessao(usuarioId: string): Promise<void> {
  const agora = new Date();
  const token = await assinadorSessao().assinar({
    sub: usuarioId,
    iat: agora.getTime(),
    exp: expiraEm(agora).getTime(),
  });

  const armazem = await cookies();
  armazem.set(nomeCookieSessao(), token, opcoesCookieSessao());
}

/**
 * Sessão atual, ou `null` se não houver.
 *
 * Devolve `null` — sem distinguir o motivo — para cookie ausente, token
 * adulterado, token vencido, usuário apagado do banco ou usuário inativado.
 * Do ponto de vista de quem chama, é tudo a mesma coisa: não está logado.
 */
export async function lerSessao(): Promise<SessaoAtual | null> {
  const armazem = await cookies();
  const token = armazem.get(nomeCookieSessao())?.value;
  if (!token) return null;

  const agora = new Date();
  const payload = await assinadorSessao().verificar(token, agora);
  if (!payload) return null;

  // Teto absoluto: sessão velha demais reautentica, mesmo com `exp` renovado.
  // Pura função do token (`iat` de origem) + relógio — não precisa do banco.
  if (agora.getTime() - payload.iat >= TETO_ABSOLUTO_SESSAO_MS) return null;

  const usuario = await prisma.usuario.findUnique({
    where: { id: payload.sub },
    // `select` explícito: `senhaHash` não sai daqui nem por acidente.
    select: {
      id: true,
      username: true,
      nome: true,
      papel: true,
      setorId: true,
      ativo: true,
      precisaTrocarSenha: true,
      senhaAlteradaEm: true,
    },
  });

  // Fonte de verdade é o banco: quem foi inativado deixa de ter sessão já no
  // próximo request, mesmo com o cookie ainda dentro da validade.
  if (!usuario || !usuario.ativo) return null;

  // Revogação na troca de senha: um token emitido ANTES da troca foi assinado
  // com a senha antiga e não vale mais. `null` (nunca trocou) não revoga nada.
  if (usuario.senhaAlteradaEm && payload.iat < usuario.senhaAlteradaEm.getTime()) {
    return null;
  }

  return {
    id: usuario.id,
    username: usuario.username,
    nome: usuario.nome,
    papel: usuario.papel,
    setorId: usuario.setorId,
    precisaTrocarSenha: usuario.precisaTrocarSenha,
  };
}

/**
 * Sessão atual, ou erro.
 *
 * É a forma usada nas **server actions** (primeiro passo da espinha
 * obrigatória). Páginas e layouts usam `lerSessao()` e redirecionam, porque
 * numa navegação a resposta certa é levar para `/login`, não estourar.
 */
export async function exigirSessao(): Promise<SessaoAtual> {
  const sessao = await lerSessao();
  if (!sessao) throw new ErroNaoAutenticado();
  return sessao;
}

/**
 * Guarda de papel — roda no SERVIDOR, com o papel vindo do banco.
 *
 * O middleware faz só a checagem otimista ("tem cookie válido?"); a decisão de
 * permissão é aqui, no layout, na página ou na action. Confiar em papel que
 * viajou no cookie é exatamente o achado que aparece em auditoria.
 */
export function exigirPapelNaSessao(
  sessao: UsuarioSessao,
  permitidos: readonly Papel[],
): void {
  exigirPapel(sessao.papel, permitidos);
}

/** Logout: apaga o cookie de sessão. */
export async function encerrarSessao(): Promise<void> {
  const armazem = await cookies();
  armazem.delete(nomeCookieSessao());
}
