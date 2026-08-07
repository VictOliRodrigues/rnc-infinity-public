'use server';

/**
 * Server actions do tratamento do RAC em duas etapas (§7.2) — E11 · T11.4 e T11.5.
 *
 * - `registrarAcaoImediataRac` (etapa 1) — ação imediata + análise. Move
 *   `ABERTO → EM_TRATAMENTO`. **Sem assinatura** (a assinatura cobre o tratamento
 *   inteiro e é só na etapa 2, como a designação do RNC não assina).
 * - `concluirTratamentoRac` (etapa 2) — causa raiz, ações corretivas,
 *   desdobramentos e a **assinatura do responsável pelo processo**. Move
 *   `EM_TRATAMENTO → AGUARDANDO_VERIFICACAO`.
 *
 * Espinha (espelha `tratativa.ts`/`encerramento.ts`): `exigirSessao()` →
 * `obterRac` (visibilidade no `where`) → guarda de **estado** → `transicaoRac()`
 * (guarda de **pessoa** — o responsável pelo processo — e destino) → [etapa 2]
 * validar → `confirmarAssinatura` → escrita em `@rnc/db` → `revalidatePath`.
 *
 * Contrato herdado do RNC: **estado errado devolve `{ ok: false }`; pessoa errada
 * LANÇA `ErroAutorizacao`.** A conclusão exige causa raiz e ao menos uma ação
 * corretiva **sempre** — `rac.acaoImediataEficaz` não entra na validação, porque
 * o campo 4 registra o resultado da contenção sem bifurcar o formulário (§4 do
 * módulo, correção de 05/08/2026).
 *
 * **A trilha nasce na E12** (`LogAuditoria.racId`): a etapa 1 grava
 * `RAC_ACAO_IMEDIATA_REGISTRADA` e a etapa 2 `RAC_TRATAMENTO_CONCLUIDO`, dentro da
 * transação da escrita.
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  AcaoTransicaoRac,
  ErroAutorizacao,
  ErroTransicaoRac,
  StatusRac,
  criarAcaoImediataSchema,
  criarConclusaoTratamentoSchema,
  dataIsoParaData,
  transicaoRac,
  type ContextoAcaoRac,
} from '@rnc/core';
import {
  registrarAcaoImediataRac as registrarAcaoImediataRacDb,
  registrarConclusaoTratamentoRac as registrarConclusaoTratamentoRacDb,
} from '@rnc/db';

import { ErroAssinaturaRecusada, confirmarAssinatura } from '@/lib/assinatura';
import { carimboAuditoria } from '@/lib/auditoria';
import { obterRac } from '@/lib/consulta-rac';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { ErroBloqueio } from '@/lib/rate-limit';
import { exigirSessao, type SessaoAtual } from '@/lib/sessao';

/** Retorno comum — sucesso, ou falha com mensagem para a tela. */
export type ResultadoTratamento = { ok: true } | { ok: false; mensagem: string };

const ROTA_LISTA_RAC = '/rac';

const MSG_NAO_ENCONTRADO = 'RAC não encontrado ou fora do seu alcance de visibilidade.';
const MSG_ESTADO_TRATAMENTO = 'Este RAC não está aberto para tratamento.';
const MSG_ESTADO_CONCLUSAO = 'Este RAC não está em tratamento.';
const MSG_ESTADO_MUDOU =
  'A situação deste RAC mudou enquanto você preenchia. Recarregue e tente novamente.';

/** Uma ação do plano como o formulário a envia (prazo em ISO). */
type AcaoImediataEntrada = { descricao: string; responsavelId: string; prazo: string };
type AcaoCorretivaEntrada = {
  descricao: string;
  responsavelId: string;
  setorId: string;
  prazo: string;
};

export type EntradaRegistrarAcaoImediataRac = {
  racId: string;
  acoesImediatas: AcaoImediataEntrada[];
  acaoImediataEficaz: boolean;
  analiseResponsavelId: string;
  /** Dia inteiro em ISO `AAAA-MM-DD`. */
  analiseData: string;
  analiseObs?: string;
};

export type EntradaConcluirTratamentoRac = {
  racId: string;
  /** Campo 5 — obrigatório em todo RAC. */
  causaRaiz: string;
  /** Campo 6 — ao menos uma; quem recusa a lista vazia é o schema. */
  acoesCorretivas: AcaoCorretivaEntrada[];
  atualizarRiscos: boolean;
  podeOutrosProcessos: boolean;
  podeOutrosProcessosDesc?: string;
  necessitaMudancaSg: boolean;
  /** Reconfirmação de senha do modal de assinatura (§7.2). */
  senha: string;
};

/**
 * O RAC como as actions o leem para autorizar — o recorte de `obterRac`.
 *
 * `acaoImediataEficaz` saiu daqui com o fim do desvio do campo 4: a etapa 2 não
 * lê mais a eficácia para decidir o que exigir.
 */
type RacAutorizacao = {
  status: StatusRac;
  responsavelProcessoId: string;
};

/** O contexto que a matriz §9 observa, montado a partir do RAC e da sessão. */
function contextoDe(rac: RacAutorizacao, sessao: SessaoAtual): ContextoAcaoRac {
  return {
    papel: sessao.papel,
    status: rac.status,
    // Ser o responsável pelo processo é sobre a PESSOA designada, não o papel.
    ehResponsavelProcesso: rac.responsavelProcessoId === sessao.id,
    // O tratamento (TRATAR/CONCLUIR) não olha o eixo das ações — o plano de ação
    // tem action própria (`concluirAcaoRac`).
    ehResponsavelAcao: false,
  };
}

/**
 * O destino da transição, convertendo a recusa do domínio no erro da web.
 *
 * `transicaoRac` lança `ErroTransicaoRac`; a fronteira da web fala
 * `ErroAutorizacao`, que é o que as telas e o `ModalAssinatura` sabem tratar.
 */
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
 * Registra a etapa 1 do tratamento (ação imediata + análise) e move o RAC para
 * `EM_TRATAMENTO`. **Não assina.**
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o responsável pelo processo.
 */
export async function registrarAcaoImediataRac(
  entrada: EntradaRegistrarAcaoImediataRac,
): Promise<ResultadoTratamento> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar. O "hoje" de referência é o do SERVIDOR.
  const schema = criarAcaoImediataSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { acoesImediatas, acaoImediataEficaz, analiseResponsavelId, analiseData, analiseObs } =
    analise.data;

  // 3. Carregar com a visibilidade no `where`.
  const rac = await obterRac(sessao, entrada.racId);
  if (!rac) return { ok: false, mensagem: MSG_NAO_ENCONTRADO };

  // 4a. Guarda de ESTADO, antes da de pessoa: "não está aberto" é resposta de
  //     formulário, não falha de permissão.
  if (rac.status !== StatusRac.ABERTO) {
    return { ok: false, mensagem: MSG_ESTADO_TRATAMENTO };
  }

  // 4b. Guarda de PESSOA **e** destino (o responsável pelo processo trata).
  const statusDestino = destinoAutorizado(
    AcaoTransicaoRac.TRATAR,
    contextoDe(rac, sessao),
    'Somente o responsável pelo processo pode tratar este RAC.',
  );

  // 5. Gravar. `responsavelProcessoId` vem da sessão — já confirmado ser ele.
  //    Guarda otimista; as ações imediatas viram linhas de `RacAcao`.
  const confirmado = await registrarAcaoImediataRacDb({
    racId: entrada.racId,
    responsavelProcessoId: sessao.id,
    acoesImediatas: acoesImediatas.map((acao) => ({
      descricao: acao.descricao,
      responsavelId: acao.responsavelId,
      prazo: dataIsoParaData(acao.prazo),
    })),
    acaoImediataEficaz,
    analiseResponsavelId,
    analiseData: dataIsoParaData(analiseData),
    analiseObs,
    statusEsperado: rac.status,
    statusDestino,
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RAC_ACAO_IMEDIATA_REGISTRADA, {
      responsavelProcesso: sessao.nome,
      responsavelProcessoUsername: sessao.username,
      acaoImediataEficaz,
    }),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 6. Revalidar: a lista e o detalhe trocam o status; a etapa 2 fica disponível.
  revalidatePath(ROTA_LISTA_RAC);
  revalidatePath(`/rac/${entrada.racId}`);
  return { ok: true };
}

/**
 * Conclui o tratamento (etapa 2), assinado, e move o RAC para
 * `AGUARDANDO_VERIFICACAO`.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o responsável pelo processo.
 */
export async function concluirTratamentoRac(
  entrada: EntradaConcluirTratamentoRac,
): Promise<ResultadoTratamento> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Carregar com a visibilidade no `where`. O RAC vem ANTES da validação por
  //    causa das guardas de estado e de pessoa — que continuam primeiro —, não
  //    mais para montar o schema: a etapa 2 não depende do campo 4.
  const rac = await obterRac(sessao, entrada.racId);
  if (!rac) return { ok: false, mensagem: MSG_NAO_ENCONTRADO };

  // 3a. Guarda de ESTADO: só `EM_TRATAMENTO`. Estado errado → formulário.
  if (rac.status !== StatusRac.EM_TRATAMENTO) {
    return { ok: false, mensagem: MSG_ESTADO_CONCLUSAO };
  }

  // 3b. Guarda de PESSOA **e** destino — antes de validar e de assinar, para que
  //     pessoa errada LANCE em vez de gastar Argon2id.
  const statusDestino = destinoAutorizado(
    AcaoTransicaoRac.CONCLUIR,
    contextoDe(rac, sessao),
    'Somente o responsável pelo processo pode concluir o tratamento deste RAC.',
  );

  // 4. Validar. Causa raiz e ao menos uma ação corretiva são exigidas em todo
  //    RAC (§4 do módulo) — o "hoje" de referência é o do SERVIDOR.
  const schema = criarConclusaoTratamentoSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const {
    causaRaiz,
    acoesCorretivas,
    atualizarRiscos,
    podeOutrosProcessos,
    podeOutrosProcessosDesc,
    necessitaMudancaSg,
  } = analise.data;

  // 5. Assinar (§7.2). Só agora a senha é verificada.
  let carimbo;
  try {
    carimbo = await confirmarAssinatura(entrada.senha);
  } catch (erro) {
    if (erro instanceof ErroAssinaturaRecusada || erro instanceof ErroBloqueio) {
      return { ok: false, mensagem: erro.message };
    }
    throw erro;
  }

  // 6. Gravar, campo a campo. `assinadoResponsavelProcessoEm` recebe o MESMO
  //    instante do carimbo. Guarda otimista; as corretivas viram `RacAcao`.
  const confirmado = await registrarConclusaoTratamentoRacDb({
    racId: entrada.racId,
    responsavelProcessoId: sessao.id,
    causaRaiz,
    acoesCorretivas: acoesCorretivas.map((acao) => ({
      descricao: acao.descricao,
      responsavelId: acao.responsavelId,
      setorId: acao.setorId,
      prazo: dataIsoParaData(acao.prazo),
    })),
    atualizarRiscos,
    podeOutrosProcessos,
    podeOutrosProcessosDesc,
    necessitaMudancaSg,
    assinadoResponsavelProcessoEm: carimbo.assinadoEm,
    statusEsperado: rac.status,
    statusDestino,
    auditoria: await carimboAuditoria(sessao.id, AcaoAuditoria.RAC_TRATAMENTO_CONCLUIDO, {
      responsavelProcesso: sessao.nome,
      responsavelProcessoUsername: sessao.username,
      desfecho: statusDestino,
    }),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 7. Revalidar: o RAC sai da fila do responsável e vai para a verificação (E12).
  revalidatePath(ROTA_LISTA_RAC);
  revalidatePath(`/rac/${entrada.racId}`);
  return { ok: true };
}
