/**
 * Tipos compartilhados do domínio que não são enums.
 *
 * Referência: escopo seção 2 (perfis) e seção 5.2 (regra de visibilidade).
 */

import type { Papel } from './enums';

/**
 * O usuário como o domínio o enxerga — o "quem" de toda decisão de acesso.
 *
 * É deliberadamente MENOR que o `Usuario` do Prisma: carrega só o necessário
 * para autorizar e identificar, e **nunca** `senhaHash`, `ativo` ou
 * `precisaTrocarSenha`. Quem monta este objeto é `apps/web/lib/sessao.ts`, a
 * partir de um `select` explícito no banco; o hash não chega nem a sair da
 * camada de dados.
 *
 * Este é o MESMO tipo que `podeVer(usuario, rnc)` e `whereVisibilidade(usuario)`
 * vão consumir em E5 (T5.1) — `setorId` está aqui justamente por causa da regra
 * do líder de setor ("enxerga todos os RNC em que seu setor aparece"), que ainda
 * não existe. Definir o contrato agora evita reescrever a assinatura daquelas
 * funções depois.
 *
 * `setorId` é obrigatório porque no `schema.prisma` todo `Usuario` pertence a um
 * `Setor` (`setorId String`, não anulável).
 */
export type UsuarioSessao = {
  id: string;
  username: string;
  nome: string;
  papel: Papel;
  setorId: string;
};
