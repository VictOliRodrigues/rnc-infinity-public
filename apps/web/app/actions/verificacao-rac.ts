'use server';

/**
 * Server actions da verificação e do cancelamento do RAC (§7.3 e §9 do módulo) —
 * E12 · T12.2.
 *
 * As **duas saídas** do ciclo do RAC pelo RGQ, no mesmo arquivo (como
 * `encerramento.ts` no RNC): compartilham a leitura de autorização (`obterRac`),
 * as mensagens de estado e a conversão de `ErroTransicaoRac` em `ErroAutorizacao`.
 *
 * - `verificarRac` — a verificação de eficácia (campo 10). **Assina** (a segunda
 *   das duas assinaturas de §4 do módulo). "Eficaz?" desdobra a ação de UI
 *   `VERIFICAR` em `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ`; o desfecho vem de
 *   `transicaoRac`, não da action. Reprovar **não reabre** — a Nova Ação é aberta
 *   à parte (abertura encadeada, `/rac/abertura?novaAcaoDe=<id>`).
 * - `cancelarRac` — o cancelamento com justificativa (§9). **Não assina.**
 *
 * Espinha (espelha `encerramento.ts`): `exigirSessao()` → Zod compartilhado →
 * `obterRac` (visibilidade no `where`) → guarda de **estado** → `transicaoRac()`
 * (guarda de papel **e** destino) → [verificação] `confirmarAssinatura` → escrita
 * em `@rnc/db` → `revalidatePath`.
 *
 * Contrato herdado do RNC: **estado errado devolve `{ ok: false }`; papel errado
 * LANÇA `ErroAutorizacao`.** Por isso a guarda de estado vem **antes** de
 * `transicaoRac()`. `verificarRac` valida ANTES de assinar (Argon2id é caro).
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  AcaoTransicaoRac,
  ErroAutorizacao,
  ErroTransicaoRac,
  StatusRac,
  cancelamentoRacSchema,
  criarVerificacaoRacSchema,
  ehStatusRacEmAberto,
  transicaoRac,
  type ContextoAcaoRac,
} from '@rnc/core';
import { cancelarRac as cancelarRacDb, verificarRac as verificarRacDb } from '@rnc/db';

import { ErroAssinaturaRecusada, confirmarAssinatura } from '@/lib/assinatura';
import { carimboAuditoria } from '@/lib/auditoria';
import { obterRac } from '@/lib/consulta-rac';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { ErroBloqueio } from '@/lib/rate-limit';
import { exigirSessao, type SessaoAtual } from '@/lib/sessao';

/** Retorno comum das duas actions. */
export type ResultadoVerificacaoRac = { ok: true } | { ok: false; mensagem: string };

const ROTA_LISTA_RAC = '/rac';

const MSG_NAO_ENCONTRADO = 'RAC não encontrado ou fora do seu alcance de visibilidade.';
const MSG_ESTADO_VERIFICACAO = 'Este RAC não está aguardando verificação.';
const MSG_ESTADO_CANCELAMENTO = 'Este RAC já está encerrado e não pode ser cancelado.';
const MSG_ESTADO_MUDOU =
  'A situação deste RAC mudou enquanto você preenchia. Recarregue e tente novamente.';

export type EntradaVerificarRac = {
  racId: string;
  implementado: boolean;
  eficaz: boolean;
  observacoes?: string;
  /** Reconfirmação de senha do modal de assinatura (§4). */
  senha: string;
};

export type EntradaCancelarRac = {
  racId: string;
  justificativa: string;
};

/** O RAC como as actions o leem para autorizar — o recorte de `obterRac`. */
type RacAutorizacao = { status: StatusRac; responsavelProcessoId: string | null };

/** O contexto que a matriz §9 observa. Verificar/cancelar são `soRgq` — os eixos
 * de pessoa não decidem aqui, mas o contexto é montado por inteiro. */
function contextoDe(rac: RacAutorizacao, sessao: SessaoAtual): ContextoAcaoRac {
  return {
    papel: sessao.papel,
    status: rac.status,
    ehResponsavelProcesso:
      rac.responsavelProcessoId !== null && rac.responsavelProcessoId === sessao.id,
    ehResponsavelAcao: false,
  };
}

/** O destino da transição, convertendo a recusa do domínio no erro da web. */
function destinoAutorizado(
  acao: AcaoTransicaoRac,
  ctx: ContextoAcaoRac,
  mensagem: string,
): StatusRac {
  try {
    return transicaoRac(acao, ctx);
  } catch (erro) {
    if (erro instanceof ErroTransicaoRac) throw new ErroAutorizacao(mensagem);
    throw erro;
  }
}

/**
 * Registra a verificação da eficácia e encerra o RAC (§7.3).
 *
 * "Eficaz = Sim" → `ENCERRADO_EFICAZ`; "Não" → `ENCERRADO_INEFICAZ`. Qual dos dois
 * é decisão de `transicaoRac()`, a partir da ação escolhida aqui.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o RGQ (§7.3 — a verificação é exclusiva dele).
 */
export async function verificarRac(entrada: EntradaVerificarRac): Promise<ResultadoVerificacaoRac> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar ANTES de assinar. O `hojeIso` é do SERVIDOR (mantido por simetria).
  const schema = criarVerificacaoRacSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { implementado, eficaz, observacoes } = analise.data;

  // 3. Carregar com a visibilidade no `where`.
  const rac = await obterRac(sessao, entrada.racId);
  if (!rac) return { ok: false, mensagem: MSG_NAO_ENCONTRADO };

  // 4a. Guarda de ESTADO, antes da de papel: "não está aguardando verificação" é
  //     resposta de formulário, não falha de permissão.
  if (rac.status !== StatusRac.AGUARDANDO_VERIFICACAO) {
    return { ok: false, mensagem: MSG_ESTADO_VERIFICACAO };
  }

  // 4b. Guarda de PAPEL **e** destino, numa consulta só. A resposta "Eficaz?" é o
  //     que desdobra a ação de UI `VERIFICAR` em duas transições.
  const acao = eficaz ? AcaoTransicaoRac.VERIFICAR_EFICAZ : AcaoTransicaoRac.VERIFICAR_INEFICAZ;
  const statusDestino = destinoAutorizado(
    acao,
    contextoDe(rac, sessao),
    'Somente a Gestão da Qualidade pode verificar este RAC.',
  );

  // 5. Assinar (§4). Só agora a senha é verificada.
  let carimbo;
  try {
    carimbo = await confirmarAssinatura(entrada.senha);
  } catch (erro) {
    if (erro instanceof ErroAssinaturaRecusada || erro instanceof ErroBloqueio) {
      return { ok: false, mensagem: erro.message };
    }
    throw erro;
  }

  // 6. Gravar o campo 10, campo a campo. `rgqId` vem da SESSÃO; `assinadoRgqEm`
  //    recebe o MESMO instante do carimbo. Guarda otimista.
  const confirmado = await verificarRacDb({
    racId: entrada.racId,
    rgqId: sessao.id,
    implementado,
    eficaz,
    verificacaoObs: observacoes,
    assinadoRgqEm: carimbo.assinadoEm,
    statusEsperado: rac.status,
    statusDestino,
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RAC_VERIFICADO, {
      rgq: sessao.nome,
      rgqUsername: sessao.username,
      desfecho: statusDestino,
      implementado,
      eficaz,
    }),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 7. Revalidar.
  revalidatePath(ROTA_LISTA_RAC);
  revalidatePath(`/rac/${entrada.racId}`);
  return { ok: true };
}

/**
 * Cancela o RAC com justificativa (§9) — a outra saída do ciclo.
 *
 * **Não pede senha** (§9: justificativa, não assinatura). O que protege o ato é a
 * justificativa obrigatória mais a confirmação de irreversibilidade da tela.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o RGQ (§9 — cancelar é só dele).
 */
export async function cancelarRac(entrada: EntradaCancelarRac): Promise<ResultadoVerificacaoRac> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar. O `strip` descarta `status`/`canceladoPorId` forjados.
  const analise = cancelamentoRacSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { racId, justificativa } = analise.data;

  // 3. Carregar com a visibilidade no `where`.
  const rac = await obterRac(sessao, racId);
  if (!rac) return { ok: false, mensagem: MSG_NAO_ENCONTRADO };

  // 4a. Guarda de ESTADO: §9 autoriza em "qualquer não encerrado", a partição do
  //     core. RAC já encerrado é resposta de formulário.
  if (!ehStatusRacEmAberto(rac.status)) {
    return { ok: false, mensagem: MSG_ESTADO_CANCELAMENTO };
  }

  // 4b. Guarda de PAPEL **e** destino.
  const statusDestino = destinoAutorizado(
    AcaoTransicaoRac.CANCELAR,
    contextoDe(rac, sessao),
    'Somente a Gestão da Qualidade pode cancelar um RAC.',
  );

  // 5. Gravar. Quem cancelou e quando vêm do SERVIDOR. Guarda otimista: o `in` da
  //    partição no `where` do `@rnc/db` recusa o que encerrou no meio do caminho.
  const confirmado = await cancelarRacDb({
    racId,
    canceladoPorId: sessao.id,
    canceladoEm: new Date(),
    justificativaCancelamento: justificativa,
    statusDestino,
    // O **estado de origem** é a informação que o documento perde no ato.
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RAC_CANCELADO, {
      canceladoPor: sessao.nome,
      canceladoPorUsername: sessao.username,
      statusAnterior: rac.status,
      justificativa,
    }),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 6. Revalidar.
  revalidatePath(ROTA_LISTA_RAC);
  revalidatePath(`/rac/${racId}`);
  return { ok: true };
}
