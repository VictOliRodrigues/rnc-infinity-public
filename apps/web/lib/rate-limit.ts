/**
 * Bloqueio por tentativas — o armazenamento (T2.4).
 *
 * A REGRA (5 falhas em 15 minutos) mora em `@rnc/core`, pura e testável sem
 * mock. Aqui fica só o estado: um `Map` em memória do processo.
 *
 * Por que em memória e não em tabela: é um contêiner só, processo único
 * (docker/compose.yml). Uma tabela custaria migration e uma escrita a cada
 * senha errada, sem ganho na topologia atual. Reiniciar o contêiner zera os
 * contadores — aceitável, porque quem tenta adivinhar a senha não controla o
 * restart. Se um dia houver mais de uma instância, troca-se ESTE arquivo
 * (Redis, tabela); a regra do core não muda uma linha.
 *
 * As chaves são por **identidade, não por IP** (escopo §5.1 protege a conta), e
 * são SEPARADAS por finalidade: errar o login de alguém não pode travar a
 * assinatura de quem já está dentro do sistema.
 */

import {
  bloqueadoAte,
  estaBloqueado,
  registrarFalha as registrarFalhaPura,
  type EstadoTentativas,
} from '@rnc/core';

import { formatarDataHora } from './format';

const tentativas = new Map<string, EstadoTentativas>();

/** Chave do bloqueio de login — o username digitado (escopo §5.1). */
export function chaveLogin(username: string): string {
  return `login:${username}`;
}

/** Chave do bloqueio do modal de assinatura — o usuário logado (escopo §4). */
export function chaveAssinatura(usuarioId: string): string {
  return `assinatura:${usuarioId}`;
}

/**
 * Chave do teto de exportações de PDF — o usuário logado (Fase C).
 *
 * Namespace próprio, separado de `login:`/`assinatura:`: estourar a exportação
 * não pode travar a assinatura de quem já está dentro, nem vice-versa. O render
 * de PDF é caro (ver `lib/limite-render`); este teto barra o mesmo usuário
 * disparando exportações em rajada.
 */
export function chavePdf(usuarioId: string): string {
  return `pdf:${usuarioId}`;
}

/**
 * Chave do teto de ESCRITA (abertura de RNC/RAC) — o usuário logado (Fase C).
 *
 * Diferente do login em uma coisa: **não é zerada pelo sucesso**. Login limpa a
 * chave ao acertar a senha (o objetivo é barrar adivinhação); a criação conta
 * cada abertura bem-sucedida, porque o que se barra aqui é criação em massa —
 * quem chama `registrarFalha` a cada criação **não** chama `limpar` depois.
 */
export function chaveCriacao(usuarioId: string): string {
  return `criacao:${usuarioId}`;
}

/** Tentativa barrada porque a chave está bloqueada. Carrega a hora de liberação. */
export class ErroBloqueio extends Error {
  readonly liberaEm: Date;

  constructor(liberaEm: Date) {
    super(
      `Muitas tentativas seguidas. Tente novamente após ${formatarDataHora(liberaEm)}.`,
    );
    this.name = 'ErroBloqueio';
    this.liberaEm = liberaEm;
  }
}

/**
 * Interrompe se a chave estiver bloqueada.
 *
 * Chamado ANTES do trabalho caro (Argon2id no login/assinatura; a escrita na
 * criação) — é o que impede que uma chave travada continue consumindo CPU a cada
 * tentativa.
 *
 * @param agora Injetável para teste; na aplicação é o relógio da borda.
 * @param max Teto de falhas na janela. Ausente → `MAX_TENTATIVAS` (5, do
 *   login/assinatura); a criação de RNC/RAC passa `MAX_CRIACAO`. Repassado ao
 *   core, que aplica o default quando `undefined`.
 */
export function garantirNaoBloqueado(
  chave: string,
  agora: Date = new Date(),
  max?: number,
): void {
  const estado = tentativas.get(chave) ?? [];
  if (!estaBloqueado(estado, agora, max)) return;

  // `bloqueadoAte` só devolve `null` quando não há bloqueio, e acabamos de
  // confirmar que há; o fallback existe só para não precisar de `!`.
  throw new ErroBloqueio(bloqueadoAte(estado, agora, max) ?? agora);
}

/** Contabiliza uma falha de credencial para a chave. */
export function registrarFalha(chave: string, agora: Date = new Date()): void {
  tentativas.set(chave, registrarFalhaPura(tentativas.get(chave) ?? [], agora));
}

/** Zera a chave — chamado no sucesso (login ou assinatura confirmada). */
export function limpar(chave: string): void {
  tentativas.delete(chave);
}

/**
 * Zera TODAS as chaves.
 *
 * Existe para os testes: o `Map` é de módulo e sobrevive entre casos, então sem
 * um reset no `beforeEach` um teste de bloqueio contaminaria todos os demais.
 */
export function limparTudo(): void {
  tentativas.clear();
}
