'use server';

/**
 * Server actions da tratativa (escopo §5.5 e §5.6) — E6 · T6.1, T6.2 e T6.4.
 *
 * Duas actions, uma épica — a primeira que **muda o estado** de uma RNC:
 *
 * - `designarResponsavel` — designa E redesigna. A diferença é só o estado de
 *   origem (`ABERTA` × `EM_TRATATIVA`), e as duas gravam `EM_TRATATIVA`; separá-las
 *   duplicaria a guarda inteira por causa de um literal.
 * - `registrarTratativa` — a segunda das três assinaturas do fluxo (§4).
 *
 * Ambas seguem a espinha obrigatória (reference doc `rnc-web.md`):
 * `exigirSessao()` → Zod compartilhado → `obterRnc` (visibilidade no `where`) →
 * guarda de estado → `transicao()` → [tratativa] `confirmarAssinatura` → escrita
 * em `@rnc/db` → `revalidatePath`. Decisões que valem registrar:
 *
 * 1. **Autoriza com `transicao()` (E7 · T7.4).** Uma chamada só responde às duas
 *    perguntas: *pode?* (delegando a `podeExecutar` na matriz de
 *    `estado/acoes.ts`) e *vira o quê?*. O `statusDestino` desce daí até
 *    `@rnc/db`, e com isso **nenhum literal de status sobrou** nesta camada nem
 *    na de dados — que era o ponto de T7.4.
 * 2. **Estado errado devolve `{ ok: false }`; papel/pessoa errados LANÇAM
 *    `ErroAutorizacao`.** São coisas diferentes: "a RNC não está mais nesse
 *    estado" é resposta de formulário (o RGQ pode designar, só não a partir
 *    daqui); "você não pode fazer isso" é falha de permissão. `ErroNaoAutenticado`
 *    também lança — para sessão morta, a resposta certa é a navegação seguinte
 *    levar ao login.
 * 3. **Designar não pede assinatura** (§4 lista abertura, tratativa e
 *    verificação; §5.5 chama a designação de "modal simples"). Grava
 *    `designadoPorId` e `designadoEm` — quem trocou e quando —, ambos do
 *    servidor, nunca do cliente.
 * 4. **`registrarTratativa` valida ANTES de assinar.** Argon2id é caro e consome
 *    tentativa do rate limit; formulário inválido não pode gastar uma. Erro de
 *    assinatura (`ErroAssinaturaRecusada` e `ErroBloqueio`) volta como
 *    `{ ok: false, mensagem }` — o Next redige erros lançados por server action
 *    em produção, e quem lança para o `ModalAssinatura` é o formulário.
 *
 * **Guarda otimista:** as duas escritas de `@rnc/db` devolvem `false` quando o
 * estado mudou entre ler (para autorizar) e gravar. `false` vira mensagem, nunca
 * sucesso silencioso.
 *
 * **Log de auditoria (E8 · T8.1):** §9 lista "designação" e "redesignação" como
 * eventos distintos, e a distinção já existe — é `acaoDeDesignacao`, a mesma que
 * escolhe a transição. Duas fontes seriam uma a mais. As reconferências de
 * responsável e de setor passaram a devolver o **nome**, e não só um booleano,
 * porque o `detalhe` guarda nome junto do id: a linha do tempo precisa continuar
 * legível anos depois, sem depender de join com um cadastro que pode ter sido
 * inativado (§2 — usuário nunca é excluído). É a mesma razão pela qual o carimbo
 * de assinatura copia `nome`/`username` (§4).
 */

import { revalidatePath } from 'next/cache';

import {
  AcaoAuditoria,
  AcaoTransicao,
  ErroAutorizacao,
  ErroTransicao,
  StatusRnc,
  criarTratativaSchema,
  dataIsoParaData,
  designacaoSchema,
  detalheDeAlteracao,
  transicao,
  type ContextoAcao,
  type Disposicao,
} from '@rnc/core';
import {
  prisma,
  designarResponsavel as designarResponsavelDb,
  registrarTratativa as registrarTratativaDb,
} from '@rnc/db';

import { ErroAssinaturaRecusada, confirmarAssinatura } from '@/lib/assinatura';
import { carimboAuditoria } from '@/lib/auditoria';
import { obterRnc } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { ErroBloqueio } from '@/lib/rate-limit';
import { exigirSessao, type SessaoAtual } from '@/lib/sessao';

/** Retorno comum das duas actions — sucesso, ou falha com mensagem para a tela. */
export type ResultadoTratativa =
  | { ok: true }
  | { ok: false; mensagem: string };

/** Rota da lista de RNC (E5 · T5.2) — revalidada quando o estado muda. */
const ROTA_LISTA_RNC = '/rnc';

/** Mensagens de falha esperada (não excepcional). */
const MSG_NAO_ENCONTRADA =
  'RNC não encontrada ou fora do seu alcance de visibilidade.';
const MSG_ESTADO_DESIGNACAO =
  'Esta RNC não está em um estado que permita designação.';
const MSG_ESTADO_TRATATIVA =
  'Esta RNC não está em tratativa.';
const MSG_RESPONSAVEL_INATIVO =
  'A pessoa selecionada não está mais ativa. Recarregue e tente novamente.';
const MSG_SETOR_INATIVO =
  'O setor selecionado não está mais ativo. Recarregue e tente novamente.';
const MSG_ESTADO_MUDOU =
  'A situação desta RNC mudou enquanto você preenchia. Recarregue e tente novamente.';

export type EntradaDesignarResponsavel = {
  rncId: string;
  responsavelId: string;
  responsavelSetorId: string;
};

export type EntradaRegistrarTratativa = {
  rncId: string;
  disposicoes: Disposicao[];
  disposicaoOutro?: string;
  descricaoDisposicao: string;
  /** Dia inteiro em ISO `AAAA-MM-DD` — ver `@rnc/core/datas`. */
  dataResolucao: string;
  /** Reconfirmação de senha do modal de assinatura (§4). */
  senha: string;
};

/**
 * A RNC como as actions a leem para autorizar — o recorte de `obterRnc`.
 *
 * `responsavel` entra por causa do log de redesignação (T8.1): é o **"antes"**
 * do antes/depois, e o documento não o guarda — `responsavelId`/`designadoEm`
 * são sempre a designação **vigente**. Quem estava com a RNC antes só existe na
 * trilha.
 */
type RncAutorizacao = {
  status: StatusRnc;
  responsavelId: string | null;
  responsavel: { nome: string } | null;
};

/** É a pessoa da sessão o responsável designado desta RNC? (nunca deduzido do papel) */
function ehResponsavel(rnc: RncAutorizacao, sessao: SessaoAtual): boolean {
  return rnc.responsavelId !== null && rnc.responsavelId === sessao.id;
}

/**
 * A transição de designação que o estado permite, ou `null` quando nenhum a
 * permite.
 *
 * `ABERTA` → primeira designação; `EM_TRATATIVA` → redesignação (§5.5). Estado
 * encerrado ou aguardando verificação não designa — `null` vira `{ ok: false }`.
 */
function acaoDeDesignacao(status: StatusRnc): AcaoTransicao | null {
  if (status === StatusRnc.ABERTA) return AcaoTransicao.DESIGNAR;
  if (status === StatusRnc.EM_TRATATIVA) return AcaoTransicao.REDESIGNAR;
  return null;
}

/** O contexto que a matriz §6 observa, montado a partir da RNC e da sessão. */
function contextoDe(rnc: RncAutorizacao, sessao: SessaoAtual): ContextoAcao {
  return {
    papel: sessao.papel,
    status: rnc.status,
    ehResponsavel: ehResponsavel(rnc, sessao),
  };
}

/**
 * O destino da transição, convertendo a recusa do domínio no erro da web.
 *
 * `transicao` lança `ErroTransicao` (vocabulário do core); a fronteira da web
 * fala `ErroAutorizacao`, que é o contrato que E6 estabeleceu e as telas tratam.
 */
function destinoAutorizado(
  acao: AcaoTransicao,
  ctx: ContextoAcao,
  mensagem: string,
): StatusRnc {
  try {
    return transicao(acao, ctx);
  } catch (erro) {
    if (erro instanceof ErroTransicao) throw new ErroAutorizacao(mensagem);
    throw erro;
  }
}

/**
 * O **nome** do usuário quando ele existe e está ativo; `null` caso contrário.
 *
 * Devolve o nome, e não um booleano, por causa do log (T8.1): a mesma consulta
 * que reconfere a atividade já traz o que o `detalhe` precisa, sem um segundo
 * round-trip. `null` continua sendo "não pode ser designado".
 */
async function nomeSeUsuarioAtivo(id: string): Promise<string | null> {
  const usuario = await prisma.usuario.findUnique({
    where: { id },
    select: { ativo: true, nome: true },
  });
  return usuario?.ativo === true ? usuario.nome : null;
}

/** O **nome** do setor quando ele existe e está ativo; `null` caso contrário. */
async function nomeSeSetorAtivo(id: string): Promise<string | null> {
  const setor = await prisma.setor.findUnique({
    where: { id },
    select: { ativo: true, nome: true },
  });
  return setor?.ativo === true ? setor.nome : null;
}

/**
 * Designa (ou redesigna) o responsável e move a RNC para `EM_TRATATIVA`.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando o papel não
 *   pode designar (a tela não mostra o botão, mas a action é endpoint HTTP).
 */
export async function designarResponsavel(
  entrada: EntradaDesignarResponsavel,
): Promise<ResultadoTratativa> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar. O `strip` do schema descarta `designadoPorId`/`status` forjados.
  const analise = designacaoSchema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { rncId, responsavelId, responsavelSetorId } = analise.data;

  // 3. Carregar com a visibilidade no `where`. `null` = não existe OU invisível.
  const rnc = await obterRnc(sessao, rncId);
  if (!rnc) return { ok: false, mensagem: MSG_NAO_ENCONTRADA };

  // 4a. Guarda de ESTADO: a ação depende do estado de origem. Estado que não
  //     designa é resposta de formulário, não falha de permissão.
  const acao = acaoDeDesignacao(rnc.status);
  if (!acao) return { ok: false, mensagem: MSG_ESTADO_DESIGNACAO };

  // 4b. Guarda de PAPEL **e** destino, numa consulta só (T7.4): só o RGQ designa
  //     (§6), e as duas transições terminam em `EM_TRATATIVA`. Papel errado LANÇA.
  const statusDestino = destinoAutorizado(
    acao,
    contextoDe(rnc, sessao),
    'Você não tem permissão para designar o responsável desta RNC.',
  );

  // 5. Reconferir responsável e setor ativos — a lista do modal foi montada
  //    antes e pode ter envelhecido (o RGQ inativou a pessoa noutra aba). A
  //    mesma consulta traz o **nome**, que é o que o log de T8.1 precisa.
  const [nomeResponsavel, nomeSetor] = await Promise.all([
    nomeSeUsuarioAtivo(responsavelId),
    nomeSeSetorAtivo(responsavelSetorId),
  ]);
  if (nomeResponsavel === null) return { ok: false, mensagem: MSG_RESPONSAVEL_INATIVO };
  if (nomeSetor === null) return { ok: false, mensagem: MSG_SETOR_INATIVO };

  // 6. Gravar. `statusEsperado` sai do `rnc.status` já autorizado e
  //    `statusDestino` de `transicao()` — nenhum dos dois vem do cliente, e
  //    nenhum é literal desta camada. `designadoPorId`/`designadoEm` vêm do
  //    servidor. Guarda otimista, e o log na mesma transação (T8.1).
  const confirmado = await designarResponsavelDb({
    rncId,
    responsavelId,
    responsavelSetorId,
    designadoPorId: sessao.id,
    designadoEm: new Date(),
    statusEsperado: rnc.status,
    statusDestino,
    // §9 distingue designação de redesignação, e a distinção já é a `acao` que
    // escolheu a transição — reescrevê-la aqui criaria a segunda fonte.
    auditoria: await carimboAuditoria(
      sessao.id,
      acao === AcaoTransicao.DESIGNAR
        ? AcaoAuditoria.RNC_DESIGNADA
        : AcaoAuditoria.RNC_REDESIGNADA,
      detalheDeAlteracao(
        {
          responsavelId: rnc.responsavelId,
          responsavel: rnc.responsavel?.nome ?? null,
        },
        {
          responsavelId,
          responsavel: nomeResponsavel,
          responsavelSetor: nomeSetor,
        },
      ),
    ),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 7. Revalidar as duas telas: a lista ganha responsável e status novos, o
  //    detalhe troca os botões de ação.
  revalidatePath(ROTA_LISTA_RNC);
  revalidatePath(`/rnc/${rncId}`);
  return { ok: true };
}

/**
 * Registra a tratativa assinada e move a RNC para `AGUARDANDO_VERIFICACAO`.
 *
 * @throws `ErroNaoAutenticado` sem sessão · `ErroAutorizacao` quando quem chama
 *   não é o responsável designado (guarda de servidor de T6.4).
 */
export async function registrarTratativa(
  entrada: EntradaRegistrarTratativa,
): Promise<ResultadoTratativa> {
  // 1. Autenticar.
  const sessao = await exigirSessao();

  // 2. Validar ANTES de assinar. O "hoje" de referência é o do SERVIDOR.
  const schema = criarTratativaSchema(dataIsoEmSaoPaulo(new Date()));
  const analise = schema.safeParse(entrada);
  if (!analise.success) {
    return {
      ok: false,
      mensagem: analise.error.issues[0]?.message ?? 'Verifique os campos do formulário.',
    };
  }
  const { disposicoes, disposicaoOutro, descricaoDisposicao, dataResolucao } = analise.data;

  // 3. Carregar com a visibilidade no `where`.
  const rnc = await obterRnc(sessao, entrada.rncId);
  if (!rnc) return { ok: false, mensagem: MSG_NAO_ENCONTRADA };

  // 4a. Guarda de ESTADO: só `EM_TRATATIVA` (§6). Estado errado → formulário.
  if (rnc.status !== StatusRnc.EM_TRATATIVA) {
    return { ok: false, mensagem: MSG_ESTADO_TRATATIVA };
  }

  // 4b. Guarda de PESSOA (T6.4) **e** destino: `TRATAR` autoriza pela pessoa
  //     designada, não pelo papel — o RGQ que não é o responsável não trata; o
  //     que é, trata. É por isso que `transicao` recebe o contexto inteiro, e
  //     não só o papel (decisão 1 do plano de E7).
  const statusDestino = destinoAutorizado(
    AcaoTransicao.TRATAR,
    contextoDe(rnc, sessao),
    'Somente o responsável designado pode preencher a tratativa desta RNC.',
  );

  // 5. Assinar (§4). Só agora a senha é verificada. Recusa e bloqueio voltam
  //    como mensagem — quem lança para o modal é o formulário.
  let carimbo;
  try {
    carimbo = await confirmarAssinatura(entrada.senha);
  } catch (erro) {
    if (erro instanceof ErroAssinaturaRecusada || erro instanceof ErroBloqueio) {
      return { ok: false, mensagem: erro.message };
    }
    throw erro;
  }

  // 6. Gravar a seção 2, campo a campo (nunca `...entrada`: é o que impede a
  //    senha em claro e um campo de outra seção de escorregarem à camada de
  //    dados). `responsavelId` vem da sessão — já confirmado ser o designado.
  //    `assinadoResponsavelEm` recebe o MESMO instante do carimbo. Guarda otimista.
  const confirmado = await registrarTratativaDb({
    rncId: entrada.rncId,
    responsavelId: sessao.id,
    disposicoes: [...disposicoes],
    disposicaoOutro,
    descricaoDisposicao,
    dataResolucao: dataIsoParaData(dataResolucao),
    assinadoResponsavelEm: carimbo.assinadoEm,
    statusEsperado: rnc.status,
    statusDestino,
    // §9 · "cada assinatura". O nome acompanha o id pelo mesmo motivo do
    // carimbo de §4; a senha, nunca — ela nem chega a esta montagem.
    auditoria: await carimboAuditoria(
      sessao.id,
      AcaoAuditoria.TRATATIVA_REGISTRADA,
      {
        responsavel: sessao.nome,
        responsavelUsername: sessao.username,
        disposicoes: [...disposicoes],
        dataResolucao,
      },
    ),
  });
  if (!confirmado) return { ok: false, mensagem: MSG_ESTADO_MUDOU };

  // 7. Revalidar: a RNC sai da fila do responsável e entra na do RGQ (§5.3).
  revalidatePath(ROTA_LISTA_RNC);
  revalidatePath(`/rnc/${entrada.rncId}`);
  return { ok: true };
}
