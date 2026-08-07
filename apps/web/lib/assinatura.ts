/**
 * Confirmação da assinatura eletrônica (T2.5) — servidor apenas.
 *
 * Escopo §4: toda assinatura do fluxo exige **reconfirmação da senha** antes do
 * envio. Este é o mecanismo único dessa reconfirmação — E4 (abertura, T4.3),
 * E6 (tratativa, T6.4) e E7 (verificação, T7.2) chamam `confirmarAssinatura` e
 * gravam o carimbo devolvido; nenhuma delas recria a verificação.
 *
 * A ordem é deliberada: **sessão → rate limit → Argon2id → carimbo**.
 * - sessão primeiro, para nunca assinar em nome de outro;
 * - rate limit antes do Argon2id, porque a verificação é cara por projeto e uma
 *   conta sob ataque não pode continuar consumindo CPU (o mesmo bloqueio do
 *   login, §4);
 * - o relógio é lido **aqui**, na borda de I/O, e passado ao core — o domínio
 *   não lê `new Date()`.
 *
 * A chave do bloqueio é `assinatura:<usuarioId>`, separada de `login:<username>`:
 * errar o login de alguém não pode travar a assinatura de quem já está dentro.
 *
 * O retorno é o `Carimbo` (4 campos) — `senhaHash` é lido em `select` explícito,
 * comparado e descartado, e nunca sai daqui.
 */

import { carimboAssinatura, confirmacaoSenhaSchema, type Carimbo } from '@rnc/core';
import { prisma } from '@rnc/db';

import { verificarSenha } from './auth';
import { chaveAssinatura, garantirNaoBloqueado, limpar, registrarFalha } from './rate-limit';
import { exigirSessao } from './sessao';

/** A senha informada no modal de assinatura não confere. */
export class ErroAssinaturaRecusada extends Error {
  constructor(mensagem = 'Senha incorreta. A assinatura não foi registrada.') {
    super(mensagem);
    this.name = 'ErroAssinaturaRecusada';
  }
}

/**
 * Reconfirma a senha do usuário logado e devolve o carimbo da assinatura.
 *
 * Lança em vez de devolver `{ ok: false }` porque o retorno de sucesso é o
 * próprio carimbo: quem chama grava o resultado direto no campo
 * `assinado*Em` — não há espaço para um valor "meio válido" nesse caminho.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroBloqueio` com a chave travada
 *   (traz a hora de liberação) · `ErroAssinaturaRecusada` com senha errada.
 */
export async function confirmarAssinatura(senha: string): Promise<Carimbo> {
  const sessao = await exigirSessao();

  const chave = chaveAssinatura(sessao.id);
  garantirNaoBloqueado(chave);

  const analise = confirmacaoSenhaSchema.safeParse({ senha });
  if (!analise.success) {
    throw new ErroAssinaturaRecusada('Informe sua senha para assinar.');
  }

  const usuario = await prisma.usuario.findUnique({
    where: { id: sessao.id },
    select: { senhaHash: true },
  });

  if (!usuario || !(await verificarSenha(usuario.senhaHash, analise.data.senha))) {
    registrarFalha(chave);
    throw new ErroAssinaturaRecusada();
  }

  limpar(chave);

  // O instante da assinatura é lido AQUI e injetado no core (que não lê relógio).
  return carimboAssinatura(sessao, new Date());
}
