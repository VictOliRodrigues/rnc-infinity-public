import { AcaoRnc, StatusRnc, ehStatusEncerrado } from '@rnc/core';

/**
 * Estado das seções do detalhe (escopo §5.8) — E5 · T5.4.
 *
 * §5.8 pede o documento inteiro em leitura, nas três seções, com as **não
 * preenchidas esmaecidas e com o status**: *"aguardando designação", "aguardando
 * tratativa de Fulano"*. Este módulo é a parte pura disso — dado o RNC, qual é o
 * estado de cada seção e qual é a frase que acompanha o esmaecido.
 *
 * Mora em `lib/` e não no componente porque é **regra de leitura, não marcação**:
 * o ambiente de teste é `node`, sem DOM, e componente React não se testa aqui.
 *
 * **A frase do próximo passo é a mesma para todos os perfis** (decisão 2 do
 * plano) — por isso `proximoPasso` não recebe papel. Um parâmetro de papel aqui
 * seria o começo de "o comum lê uma frase, o RGQ lê outra", e o detalhe deixaria
 * de ser o mesmo documento para todo mundo. Quem varia por perfil são os
 * **botões**, e isso é `acoesDisponiveis` (`@rnc/core/estado/acoes`).
 *
 * O critério de "preenchida" é a **assinatura**, não o status: é o carimbo que
 * fecha a seção (§4), e é ele que o `CarimboAssinatura` exibe no lugar da frase.
 */

/** O RNC como o detalhe o enxerga — só o necessário para decidir as seções. */
export type RncParaSecoes = {
  status: StatusRnc;
  responsavel: { nome: string } | null;
  assinadoResponsavelEm: Date | null;
  assinadoRgqEm: Date | null;
};

/**
 * O estado de uma seção do documento.
 *
 * `preenchida: true` → mostra o conteúdo e o carimbo. `preenchida: false` →
 * esmaece e mostra `aguardando`, que nunca é vazio: seção em branco sem
 * explicação parece campo que ninguém preencheu, não etapa que ainda não chegou.
 */
export type EstadoSecao = {
  preenchida: boolean;
  aguardando: string | null;
};

/** Frase de encerramento por status terminal — nenhuma delas pede ação. */
const ENCERRAMENTO: Partial<Record<StatusRnc, string>> = {
  [StatusRnc.CANCELADA]: 'RNC cancelada — esta seção não será preenchida.',
  [StatusRnc.ENCERRADA_EFICAZ]: 'RNC encerrada — esta seção não foi preenchida.',
  [StatusRnc.ENCERRADA_INEFICAZ]: 'RNC encerrada — esta seção não foi preenchida.',
};

/** Nome utilizável do responsável, ou `null` — nome em branco conta como ausente. */
function nomeDoResponsavel(rnc: RncParaSecoes): string | null {
  const nome = rnc.responsavel?.nome?.trim();
  return nome ? nome : null;
}

/** A frase de "não preenchida" de uma RNC já encerrada, se for o caso. */
function fraseDeEncerramento(status: StatusRnc): string | null {
  return ENCERRAMENTO[status] ?? null;
}

/**
 * Seção 2 — Tratativa.
 *
 * Fechada quando o responsável assinou. Antes disso, a frase diz de quem é a
 * bola: da Gestão da Qualidade enquanto ninguém foi designado, e da pessoa
 * designada depois — **nomeada**, que é o que transforma o detalhe em ferramenta
 * de cobrança (§5.8).
 */
export function estadoTratativa(rnc: RncParaSecoes): EstadoSecao {
  if (rnc.assinadoResponsavelEm !== null) {
    return { preenchida: true, aguardando: null };
  }

  const encerrada = fraseDeEncerramento(rnc.status);
  if (encerrada !== null) return { preenchida: false, aguardando: encerrada };

  if (rnc.status === StatusRnc.ABERTA) {
    return {
      preenchida: false,
      aguardando: 'Aguardando designação do responsável pela Gestão da Qualidade.',
    };
  }

  const nome = nomeDoResponsavel(rnc);

  return {
    preenchida: false,
    // Sem o nome, a frase é genérica — e não "de undefined" nem "de " apontando
    // para ninguém, que é o defeito clássico da interpolação direta.
    aguardando: nome
      ? `Aguardando tratativa de ${nome}.`
      : 'Aguardando a tratativa do responsável designado.',
  };
}

/**
 * Seção 3 — Verificação da eficácia.
 *
 * Um passo atrás da tratativa: enquanto ela não fecha, esta seção **não** está
 * esperando o RGQ — está esperando a etapa anterior. Mostrá-la como pendência do
 * RGQ colocaria trabalho na fila errada.
 */
export function estadoEficacia(rnc: RncParaSecoes): EstadoSecao {
  if (rnc.assinadoRgqEm !== null) {
    return { preenchida: true, aguardando: null };
  }

  const encerrada = fraseDeEncerramento(rnc.status);
  if (encerrada !== null) return { preenchida: false, aguardando: encerrada };

  if (rnc.assinadoResponsavelEm === null) {
    return {
      preenchida: false,
      aguardando: 'Aguardando a conclusão da tratativa para começar a verificação.',
    };
  }

  return {
    preenchida: false,
    aguardando: 'Aguardando verificação de eficácia pela Gestão da Qualidade.',
  };
}

/** O que se espera agora, e de quem — por status em aberto. */
const PROXIMO_PASSO: Partial<Record<StatusRnc, string>> = {
  [StatusRnc.ABERTA]:
    'Próximo passo: designação do responsável pela Gestão da Qualidade.',
  [StatusRnc.EM_TRATATIVA]:
    'Próximo passo: preenchimento e assinatura da tratativa pelo responsável designado.',
  [StatusRnc.AGUARDANDO_VERIFICACAO]:
    'Próximo passo: verificação de eficácia pela Gestão da Qualidade.',
};

/**
 * A frase do próximo passo, ou `null` quando a RNC já terminou.
 *
 * `null` é o que faz o painel de ações sumir. Uma frase genérica de "aguardando"
 * num RNC encerrado convidaria alguém a procurar um botão que não existe — e não
 * existe de propósito: nenhum estado terminal tem ação, nem para o RGQ (§3, sem
 * reabertura).
 */
export function proximoPasso(rnc: RncParaSecoes): string | null {
  if (ehStatusEncerrado(rnc.status)) return null;

  if (rnc.status === StatusRnc.EM_TRATATIVA) {
    const nome = nomeDoResponsavel(rnc);
    if (nome) return `Próximo passo: tratativa de ${nome}.`;
  }

  return PROXIMO_PASSO[rnc.status] ?? null;
}

/** Rótulo pt-BR de cada ação do detalhe; fallback neutro, como os demais mapas. */
const ROTULOS_ACAO: Record<AcaoRnc, string> = {
  [AcaoRnc.DESIGNAR]: 'Designar responsável',
  [AcaoRnc.REDESIGNAR]: 'Redesignar responsável',
  [AcaoRnc.TRATAR]: 'Preencher tratativa',
  [AcaoRnc.VERIFICAR]: 'Verificar eficácia',
  [AcaoRnc.CANCELAR]: 'Cancelar RNC',
  [AcaoRnc.CORRIGIR]: 'Corrigir RNC',
};

/** Texto do botão da ação. */
export function rotuloAcao(acao: AcaoRnc): string {
  return ROTULOS_ACAO[acao] ?? 'Ação';
}

/**
 * O destino de cada botão do detalhe — E6 · T6.3.
 *
 * Ponto único do destino de cada ação, irmão de `rotuloAcao`. `null` é resposta
 * legítima, não ausência dela: é o que faz o painel renderizar um botão que abre
 * diálogo (ou um desabilitado) em vez de um link para 404.
 *
 * - `TRATAR` → `/rnc/[id]/tratativa`, a única tela de ação que E6 liga. É o mesmo
 *   destino de `rotaPendencia(MINHA_TRATATIVA, id)`, e os dois precisam concordar:
 *   são o botão e o clique da pendência para a mesma tela.
 * - `VERIFICAR` → `/rnc/[id]/verificacao` (E7 · T7.1). Mesmo par da tratativa:
 *   é também o destino de `rotaPendencia(AGUARDANDO_VERIFICACAO, id)`, e os dois
 *   precisam concordar.
 * - `CORRIGIR` → `/rnc/[id]/correcao` (E8 · T8.3). A terceira tela de ação, e a
 *   única que existe também para a RNC **encerrada**: §6 é literal em que o
 *   estado exigido para editar após assinatura é *qualquer*. Não tem par em
 *   `rotaPendencia` — corrigir não é pendência de ninguém, é conserto.
 * - `DESIGNAR`/`REDESIGNAR`/`CANCELAR` → `null` porque são **modal do próprio
 *   detalhe**, não têm tela para onde navegar, e nunca terão. Na designação é
 *   §5.5 ("modal simples"); no cancelamento é a justificativa obrigatória mais a
 *   confirmação de irreversibilidade, que cabem num `Dialog`. `null` aqui é
 *   **decisão**, não implementação faltando.
 */
const ROTAS_ACAO: Record<AcaoRnc, (rncId: string) => string | null> = {
  [AcaoRnc.TRATAR]: (rncId) => `/rnc/${rncId}/tratativa`,
  [AcaoRnc.VERIFICAR]: (rncId) => `/rnc/${rncId}/verificacao`,
  [AcaoRnc.CORRIGIR]: (rncId) => `/rnc/${rncId}/correcao`,
  [AcaoRnc.DESIGNAR]: () => null,
  [AcaoRnc.REDESIGNAR]: () => null,
  [AcaoRnc.CANCELAR]: () => null,
};

/** A rota de destino da ação, ou `null` quando ela é modal do próprio detalhe. */
export function rotaAcao(acao: AcaoRnc, rncId: string): string | null {
  return ROTAS_ACAO[acao]?.(rncId) ?? null;
}

/**
 * A faixa de encerramento do detalhe (E7 · T7.2 e T7.3).
 *
 * Enquanto a RNC está viva, quem explica o estado são as três seções e o
 * `proximoPasso`. Fechada, falta a informação que **só** existe no desfecho, e
 * que sem uma faixa própria ficaria gravada sem nunca ser lida:
 *
 * - §5.7 manda o **nº da RAC** aparecer "em destaque no detalhe e no PDF" quando
 *   a solução foi inadequada. É a única ponta solta do documento — o ciclo de
 *   ação corretiva acontece fora deste sistema (§12), e é por esse número que
 *   alguém o encontra.
 * - §6 exige **justificativa** no cancelamento. O `LogAuditoria` é a trilha
 *   (T8.1), não o documento: sem a faixa, o detalhe diria "cancelada" e nada
 *   mais, para sempre — não há reabertura nem a quem perguntar (§3).
 *
 * O encerramento **eficaz não tem destaque**: não há RAC (a solução foi
 * adequada) nem justificativa. `destaque: null` é o que faz a faixa mostrar só o
 * título — um destaque vazio pareceria campo que ninguém preencheu.
 *
 * `null` para RNC em aberto é resposta legítima: é o que faz a faixa **não
 * renderizar**, em vez de renderizar vazia.
 *
 * Tipo de entrada próprio e estreito (não `RncDetalhe`): é o que permite testar
 * a regra sem montar um documento inteiro, e o que impede a faixa de passar a
 * depender de um campo novo sem que alguém perceba.
 */
export type RncEncerrado = {
  status: StatusRnc;
  numeroRacLegado: string | null;
  justificativaCancelamento: string | null;
};

/** O que a faixa mostra: um título e, quando houver, um par rótulo/valor. */
export type FaixaEncerramento = {
  titulo: string;
  destaque: { rotulo: string; valor: string } | null;
};

/**
 * Título por status terminal.
 *
 * Os três são finais, mas dizem coisas diferentes: dois contam **como** o ciclo
 * terminou, e o cancelamento conta que ele **não aconteceu**.
 */
const TITULO_ENCERRAMENTO: Partial<Record<StatusRnc, string>> = {
  [StatusRnc.ENCERRADA_EFICAZ]:
    'RNC encerrada — a solução foi considerada eficaz.',
  [StatusRnc.ENCERRADA_INEFICAZ]:
    'RNC encerrada — a solução foi considerada ineficaz.',
  [StatusRnc.CANCELADA]: 'RNC cancelada pela Gestão da Qualidade.',
};

/** Texto utilizável, ou `null` — só-espaços conta como ausente. */
function textoOuNulo(valor: string | null): string | null {
  const limpo = valor?.trim();
  return limpo ? limpo : null;
}

/** A faixa de encerramento, ou `null` enquanto a RNC ainda está em aberto. */
export function encerramentoDo(rnc: RncEncerrado): FaixaEncerramento | null {
  const titulo = TITULO_ENCERRAMENTO[rnc.status];
  if (titulo === undefined) return null;

  if (rnc.status === StatusRnc.ENCERRADA_INEFICAZ) {
    const numeroRacLegado = textoOuNulo(rnc.numeroRacLegado);
    return {
      titulo,
      destaque: numeroRacLegado === null ? null : { rotulo: 'Nº da RAC', valor: numeroRacLegado },
    };
  }

  if (rnc.status === StatusRnc.CANCELADA) {
    const justificativa = textoOuNulo(rnc.justificativaCancelamento);
    return {
      titulo,
      destaque:
        justificativa === null
          ? null
          : { rotulo: 'Justificativa do cancelamento', valor: justificativa },
    };
  }

  // Encerramento eficaz: nada a destacar — ver nota da função.
  return { titulo, destaque: null };
}
