'use server';

/**
 * Server action do modal de pendências (escopo §5.3) — E5 · T5.3.
 *
 * A lista do modal é buscada **sob demanda**, quando o modal abre, e não junto
 * com o layout: o contador (`contarPendencias`) já roda em toda navegação e uma
 * consulta por grupo em cada página seria pedágio permanente para uma tela que a
 * pessoa abre poucas vezes por dia.
 *
 * Espinha reduzida, e cada ausência é deliberada:
 *
 * - **`exigirSessao()`** — o primeiro passo continua obrigatório. Sem sessão,
 *   lança `ErroNaoAutenticado` (e a navegação seguinte leva ao login).
 * - **Sem guarda de papel.** Não há: os grupos que cada perfil recebe já são
 *   decididos por `pendenciasDe`, e não existe grupo que um papel possa pedir e
 *   não deva ver.
 * - **Sem Zod.** A action **não recebe entrada** — e é por isso que ela não a
 *   recebe: uma server action é um endpoint HTTP, então aceitar um `usuarioId`
 *   do cliente deixaria qualquer um listar a fila de trabalho alheia. O usuário
 *   vem da sessão, sempre.
 * - **Sem auditoria e sem `revalidatePath`.** É leitura: §9 lista as ações
 *   auditáveis, todas de escrita, e nada aqui invalida cache de rota.
 */

import { listarPendencias } from '@/lib/pendencias';
import { listarPendenciasRac } from '@/lib/pendencias-rac';
import { exigirSessao } from '@/lib/sessao';

/** As pendências de RNC de **quem está logado** — nunca de um alvo do cliente. */
export async function listarMinhasPendencias() {
  const sessao = await exigirSessao();
  return listarPendencias(sessao);
}

/**
 * As pendências de RAC de quem está logado (§7.4) — o grupo `MEU_TRATAMENTO`.
 *
 * Separada de `listarMinhasPendencias` (RNC) porque os itens têm forma própria
 * (responsável pelo processo, não emitente) e o sino as renderiza numa seção
 * própria — o contador do layout, esse, soma as duas.
 */
export async function listarMinhasPendenciasRac() {
  const sessao = await exigirSessao();
  return listarPendenciasRac(sessao);
}
