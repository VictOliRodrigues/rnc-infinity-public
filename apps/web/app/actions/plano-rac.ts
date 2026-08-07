'use server';

/**
 * Server action da conclusão de ação do plano do RAC (§7.4 do módulo) — E12 · T12.1.
 *
 * O responsável de uma linha do plano (imediata ou corretiva) marca a **própria
 * ação** como concluída — **sem assinatura** (é o mesmo naipe da designação: ato
 * do dia a dia, não uma das duas assinaturas de §4 do módulo).
 *
 * `CONCLUIR_ACAO` **não é transição** (muda `RacAcao.concluida`, não `Rac.status`),
 * como `CORRIGIR` no RNC. Por isso a autorização usa `podeExecutarRac` **direto**,
 * e não `transicaoRac`:
 *
 * - **A guarda grossa** é `podeExecutarRac(CONCLUIR_ACAO, …)`, que olha
 *   `ehResponsavelAcao` (a pessoa é responsável por ≥1 ação em aberto no RAC).
 *   Falha aqui LANÇA `ErroAutorizacao`.
 * - **A guarda fina** — a linha exata, do dono, não concluída, RAC ainda em
 *   `EM_TRATAMENTO` — fica no `where` do `updateMany` do `@rnc/db`. `false` do
 *   banco vira `{ ok: false }` (a ação já fora concluída, ou o RAC saiu do
 *   tratamento no meio do caminho).
 *
 * Contrato herdado: **estado errado devolve `{ ok: false }`; pessoa errada LANÇA**.
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  AcaoRac,
  ErroAutorizacao,
  StatusRac,
  concluirAcaoRacSchema,
  podeExecutarRac,
  type ContextoAcaoRac,
} from '@rnc/core';
import { concluirAcaoRac as concluirAcaoRacDb } from '@rnc/db';

import { carimboAuditoria } from '@/lib/auditoria';
import { obterRac } from '@/lib/consulta-rac';
import { exigirSessao, type SessaoAtual } from '@/lib/sessao';

export type ResultadoPlanoRac = { ok: true } | { ok: false; mensagem: string };

const ROTA_LISTA_RAC = '/rac';

const MSG_NAO_ENCONTRADO = 'RAC não encontrado ou fora do seu alcance de visibilidade.';
const MSG_ESTADO = 'Este RAC não está em tratamento.';
const MSG_ESTADO_MUDOU =
  'A ação já foi concluída ou o RAC mudou de situação. Recarregue e tente novamente.';

export type EntradaConcluirAcaoRac = {
  racId: string;
  racAcaoId: string;
};

/** O RAC como a action o lê para autorizar — o recorte de `obterRac`. */
type AcaoDoPlano = { responsavelId: string; concluida: boolean };
type RacAutorizacao = {
  status: StatusRac;
  responsavelProcessoId: string | null;
  acoes: AcaoDoPlano[];
};

/**
 * O contexto que a matriz §9 observa. `ehResponsavelAcao` é o eixo das ações: a
 * pessoa é responsável por **alguma** ação ainda em aberto (a linha específica é
 * verificada no `where` do banco).
 */
function contextoDe(rac: RacAutorizacao, sessao: SessaoAtual): ContextoAcaoRac {
  return {
    papel: sessao.papel,
    status: rac.status,
    ehResponsavelProcesso:
      rac.responsavelProcessoId !== null && rac.responsavelProcessoId === sessao.id,
    ehResponsavelAcao: rac.acoes.some(
      (acao) => acao.responsavelId === sessao.id && !acao.concluida,
    ),
  };
}

/**
 * Marca a ação do plano como concluída (§7.4).
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é responsável de nenhuma ação em aberto neste RAC.
 */
export async function concluirAcaoRac(entrada: EntradaConcluirAcaoRac): Promise<ResultadoPlanoRac> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar (só os dois ids).
  const analise = concluirAcaoRacSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os dados do formulário.',
    };
  }
  const { racId, racAcaoId } = analise.data;

  // 3. Carregar com a visibilidade no `where` — precisamos das ações para saber se
  //    a pessoa é responsável por alguma em aberto.
  const rac = await obterRac(sessao, racId);
  if (!rac) return { ok: false, mensagem: MSG_NAO_ENCONTRADO };

  // 4a. Guarda de ESTADO: só `EM_TRATAMENTO`. Estado errado → formulário.
  if (rac.status !== StatusRac.EM_TRATAMENTO) {
    return { ok: false, mensagem: MSG_ESTADO };
  }

  // 4b. Guarda grossa de PESSOA (o eixo das ações) — LANÇA quando não é dela.
  if (!podeExecutarRac(AcaoRac.CONCLUIR_ACAO, contextoDe(rac, sessao))) {
    throw new ErroAutorizacao('Você só pode concluir uma ação sob sua responsabilidade.');
  }

  // 5. Gravar. `responsavelId`/`concluidaPorId` vêm da SESSÃO; a guarda fina do
  //    `where` (linha exata, não concluída, RAC em tratamento) fica no `@rnc/db`.
  const confirmado = await concluirAcaoRacDb({
    racId,
    racAcaoId,
    responsavelId: sessao.id,
    concluidaEm: new Date(),
    concluidaPorId: sessao.id,
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RAC_ACAO_CONCLUIDA, {
      racAcaoId,
      concluidaPor: sessao.nome,
      concluidaPorUsername: sessao.username,
    }),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 6. Revalidar: a ação some do sino do responsável e o plano no detalhe atualiza.
  revalidatePath(ROTA_LISTA_RAC);
  revalidatePath(`/rac/${racId}`);
  return { ok: true };
}
