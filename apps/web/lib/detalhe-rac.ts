import { AcaoRac, StatusRac, ehStatusRacEncerrado } from '@rnc/core';

/**
 * Estado das seções do detalhe do RAC (§7.5 do módulo) — E12. Espelha
 * `detalhe-rnc.ts`.
 *
 * §7.5 pede o documento inteiro em leitura, com as seções ainda não preenchidas
 * esmaecidas e com o status. Este módulo é a parte pura disso — dado o RAC, qual é
 * o estado de cada seção, a frase que acompanha o esmaecido, a faixa de desfecho,
 * e os rótulos/rotas de cada ação.
 *
 * Mora em `lib/` e não no componente porque é **regra de leitura, não marcação**:
 * o ambiente de teste é `node`, sem DOM. `secoes-rac.tsx` só desenha, e o
 * `for005.ts` (PDF) reusa `estadoTratamento`/`estadoVerificacao`/`encerramentoDoRac`
 * — tela e papel dizem a mesma coisa sobre o mesmo RAC.
 *
 * O critério de "preenchida" é a **assinatura** (§4 do módulo), não o status.
 */

/** O RAC como o detalhe o enxerga para decidir as seções. */
export type RacParaSecoes = {
  status: StatusRac;
  responsavelProcesso: { nome: string } | null;
  assinadoResponsavelProcessoEm: Date | null;
  assinadoRgqEm: Date | null;
};

/** O estado de uma seção do documento. */
export type EstadoSecaoRac = {
  preenchida: boolean;
  aguardando: string | null;
};

/** Frase de encerramento por status terminal — nenhuma pede ação. */
const ENCERRAMENTO_RAC: Partial<Record<StatusRac, string>> = {
  [StatusRac.CANCELADO]: 'RAC cancelado — esta seção não será preenchida.',
  [StatusRac.ENCERRADO_EFICAZ]: 'RAC encerrado — esta seção não foi preenchida.',
  [StatusRac.ENCERRADO_INEFICAZ]: 'RAC encerrado — esta seção não foi preenchida.',
};

/** Nome utilizável do responsável pelo processo, ou `null`. */
function nomeDoResponsavel(rac: RacParaSecoes): string | null {
  const nome = rac.responsavelProcesso?.nome?.trim();
  return nome ? nome : null;
}

function fraseDeEncerramento(status: StatusRac): string | null {
  return ENCERRAMENTO_RAC[status] ?? null;
}

/**
 * Seção do tratamento (campos 3 a 9). Fechada quando o responsável pelo processo
 * assinou (§7.2). Antes disso, a frase diz de quem é a bola — nomeada, o que
 * transforma o detalhe em ferramenta de cobrança.
 */
export function estadoTratamento(rac: RacParaSecoes): EstadoSecaoRac {
  if (rac.assinadoResponsavelProcessoEm !== null) {
    return { preenchida: true, aguardando: null };
  }

  const encerrado = fraseDeEncerramento(rac.status);
  if (encerrado !== null) return { preenchida: false, aguardando: encerrado };

  const nome = nomeDoResponsavel(rac);
  if (rac.status === StatusRac.ABERTO) {
    return {
      preenchida: false,
      aguardando: nome
        ? `Aguardando o tratamento de ${nome}.`
        : 'Aguardando o tratamento do responsável pelo processo.',
    };
  }

  return {
    preenchida: false,
    aguardando: nome
      ? `Aguardando a conclusão do tratamento por ${nome}.`
      : 'Aguardando a conclusão do tratamento pelo responsável pelo processo.',
  };
}

/**
 * Seção da verificação (campo 10). Um passo atrás do tratamento: enquanto ele não
 * fecha, esta seção espera a etapa anterior, não o RGQ.
 */
export function estadoVerificacao(rac: RacParaSecoes): EstadoSecaoRac {
  if (rac.assinadoRgqEm !== null) {
    return { preenchida: true, aguardando: null };
  }

  const encerrado = fraseDeEncerramento(rac.status);
  if (encerrado !== null) return { preenchida: false, aguardando: encerrado };

  if (rac.assinadoResponsavelProcessoEm === null) {
    return {
      preenchida: false,
      aguardando: 'Aguardando a conclusão do tratamento para começar a verificação.',
    };
  }

  return {
    preenchida: false,
    aguardando: 'Aguardando verificação de eficácia pela Gestão da Qualidade.',
  };
}

/** O que se espera agora, e de quem — por status em aberto. */
const PROXIMO_PASSO_RAC: Partial<Record<StatusRac, string>> = {
  [StatusRac.ABERTO]:
    'Próximo passo: tratamento (ação imediata e análise) pelo responsável pelo processo.',
  [StatusRac.EM_TRATAMENTO]:
    'Próximo passo: conclusão do tratamento e assinatura pelo responsável pelo processo.',
  [StatusRac.AGUARDANDO_VERIFICACAO]:
    'Próximo passo: verificação de eficácia pela Gestão da Qualidade.',
};

/** A frase do próximo passo, ou `null` quando o RAC já terminou. */
export function proximoPassoRac(rac: RacParaSecoes): string | null {
  if (ehStatusRacEncerrado(rac.status)) return null;

  const nome = nomeDoResponsavel(rac);
  if (rac.status === StatusRac.EM_TRATAMENTO && nome) {
    return `Próximo passo: conclusão do tratamento por ${nome}.`;
  }

  return PROXIMO_PASSO_RAC[rac.status] ?? null;
}

/** Rótulo pt-BR de cada ação do detalhe do RAC; fallback neutro. */
const ROTULOS_ACAO_RAC: Record<AcaoRac, string> = {
  [AcaoRac.TRATAR]: 'Tratar (etapa 1)',
  [AcaoRac.CONCLUIR]: 'Concluir tratamento (etapa 2)',
  [AcaoRac.VERIFICAR]: 'Verificar e encerrar',
  [AcaoRac.CANCELAR]: 'Cancelar RAC',
  [AcaoRac.CONCLUIR_ACAO]: 'Concluir ação',
};

export function rotuloAcaoRac(acao: AcaoRac): string {
  return ROTULOS_ACAO_RAC[acao] ?? 'Ação';
}

/**
 * O destino de cada botão do detalhe do RAC.
 *
 * - `TRATAR`/`CONCLUIR` → telas do tratamento (E11).
 * - `VERIFICAR` → `/rac/[id]/verificacao` (E12). É também o destino de
 *   `rotaPendenciaRac(VERIFICACAO, id)` — os dois precisam concordar.
 * - `CANCELAR` → `null`: modal do próprio detalhe, sem tela.
 * - `CONCLUIR_ACAO` → `null`: não é botão do painel, mora **por linha** no plano
 *   de ação. `null` aqui é decisão, não implementação faltando.
 */
const ROTAS_ACAO_RAC: Record<AcaoRac, (racId: string) => string | null> = {
  [AcaoRac.TRATAR]: (racId) => `/rac/${racId}/tratamento`,
  [AcaoRac.CONCLUIR]: (racId) => `/rac/${racId}/conclusao`,
  [AcaoRac.VERIFICAR]: (racId) => `/rac/${racId}/verificacao`,
  [AcaoRac.CANCELAR]: () => null,
  [AcaoRac.CONCLUIR_ACAO]: () => null,
};

export function rotaAcaoRac(acao: AcaoRac, racId: string): string | null {
  return ROTAS_ACAO_RAC[acao]?.(racId) ?? null;
}

/**
 * A faixa de desfecho do detalhe do RAC (§7.3).
 *
 * Enquanto o RAC está vivo, quem explica o estado são as seções e o
 * `proximoPassoRac`. Encerrado, falta a informação que só existe no desfecho:
 *
 * - **Ineficaz** destaca o **nº da Nova Ação** encadeada (§7.3), quando já foi
 *   aberta. O vínculo é **derivado** (`novasAcoes` — o RAC cujo `novaAcaoDeId` é
 *   este), não uma coluna de número. Sem Nova Ação ainda, `destaque: null` (o RGQ
 *   pode abri-la depois).
 * - **Cancelado** destaca a **justificativa** (§9): o log é a trilha, não o
 *   documento; sem a faixa, o detalhe diria "cancelado" e nada mais.
 * - **Eficaz** não tem destaque.
 *
 * `null` para RAC em aberto faz a faixa **não renderizar**.
 */
export type RacEncerrado = {
  status: StatusRac;
  novasAcoes: { numero: string }[];
  justificativaCancelamento: string | null;
};

export type FaixaEncerramentoRac = {
  titulo: string;
  destaque: { rotulo: string; valor: string } | null;
};

const TITULO_ENCERRAMENTO_RAC: Partial<Record<StatusRac, string>> = {
  [StatusRac.ENCERRADO_EFICAZ]: 'RAC encerrado — a ação foi considerada eficaz.',
  [StatusRac.ENCERRADO_INEFICAZ]: 'RAC encerrado — a ação foi considerada ineficaz.',
  [StatusRac.CANCELADO]: 'RAC cancelado pela Gestão da Qualidade.',
};

function textoOuNulo(valor: string | null | undefined): string | null {
  const limpo = valor?.trim();
  return limpo ? limpo : null;
}

/** A faixa de desfecho, ou `null` enquanto o RAC ainda está em aberto. */
export function encerramentoDoRac(rac: RacEncerrado): FaixaEncerramentoRac | null {
  const titulo = TITULO_ENCERRAMENTO_RAC[rac.status];
  if (titulo === undefined) return null;

  if (rac.status === StatusRac.ENCERRADO_INEFICAZ) {
    const numero = textoOuNulo(rac.novasAcoes[0]?.numero);
    return {
      titulo,
      destaque: numero === null ? null : { rotulo: 'Nº da Nova Ação', valor: numero },
    };
  }

  if (rac.status === StatusRac.CANCELADO) {
    const justificativa = textoOuNulo(rac.justificativaCancelamento);
    return {
      titulo,
      destaque:
        justificativa === null
          ? null
          : { rotulo: 'Justificativa do cancelamento', valor: justificativa },
    };
  }

  return { titulo, destaque: null };
}
