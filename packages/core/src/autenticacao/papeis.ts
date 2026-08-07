/**
 * Guarda de acesso por perfil (T2.2).
 *
 * Escopo §2 e §6: três papéis, e o líder de setor **só ganha visibilidade** —
 * não designa, não verifica, não cancela. Este módulo é a forma pura da
 * pergunta "este papel pode entrar aqui?"; quem responde de verdade é o
 * servidor (`exigirPapelNaSessao` no layout/página/action da web), com o papel
 * lido do BANCO, nunca do cookie.
 *
 * Regra de projeto: **negação por padrão**. Lista de permitidos vazia nega até
 * o RGQ. Um guarda que "libera quando não sabe" é o tipo de coisa que passa
 * despercebida até a auditoria.
 */

import { Papel } from '../enums';

/** Acesso negado por papel insuficiente. Distinta de "não autenticado". */
export class ErroAutorizacao extends Error {
  constructor(mensagem = 'Seu perfil não tem permissão para esta ação.') {
    super(mensagem);
    this.name = 'ErroAutorizacao';
  }
}

/**
 * `true` se o papel está na lista de permitidos.
 *
 * Lista vazia devolve `false` — negação por padrão, sem exceção para o RGQ.
 */
export function podeAcessar(papel: Papel, permitidos: readonly Papel[]): boolean {
  return permitidos.includes(papel);
}

/** `true` só para o RGQ (o único perfil administrativo — escopo §2). */
export function ehRgq(papel: Papel): boolean {
  return papel === Papel.RGQ;
}

/**
 * Versão imperativa de `podeAcessar` para usar na espinha da server action:
 * segue em frente ou interrompe. Lança `ErroAutorizacao` quando o papel não
 * basta.
 */
export function exigirPapel(papel: Papel, permitidos: readonly Papel[]): void {
  if (!podeAcessar(papel, permitidos)) {
    throw new ErroAutorizacao();
  }
}
