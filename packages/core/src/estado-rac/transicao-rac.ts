/**
 * Máquina de estados do RAC (E11 · T11.4 e T11.5) — a **única** fonte do estado
 * resultante.
 *
 * **Espelha `estado/transicao.ts` do RNC**: duas leituras da mesma matriz +
 * `transicaoRac` delegando a `podeExecutarRac`. A guarda é **delegada, nunca
 * reescrita** — cada `AcaoTransicaoRac` declara a ação de UI que a governa e o
 * destino, e a autorização volta para a tabela de `acoes-rac.ts`. Uma segunda
 * tabela de papéis/estados aqui dentro seria a divergência que a arquitetura do
 * RNC existe para evitar.
 *
 * | Ação (`AcaoTransicaoRac`) | Ação de UI | De                     | Para                     | Quem                       |
 * |---------------------------|------------|------------------------|--------------------------|----------------------------|
 * | `TRATAR`                  | `TRATAR`   | `ABERTO`               | `EM_TRATAMENTO`          | responsável pelo processo  |
 * | `CONCLUIR`                | `CONCLUIR` | `EM_TRATAMENTO`        | `AGUARDANDO_VERIFICACAO` | responsável pelo processo  |
 * | `VERIFICAR_EFICAZ`        | `VERIFICAR`| `AGUARDANDO_VERIFICACAO` | `ENCERRADO_EFICAZ`     | RGQ                        |
 * | `VERIFICAR_INEFICAZ`      | `VERIFICAR`| `AGUARDANDO_VERIFICACAO` | `ENCERRADO_INEFICAZ`   | RGQ                        |
 * | `CANCELAR`                | `CANCELAR` | não encerrado          | `CANCELADO`              | RGQ                        |
 *
 * **Cinco transições** depois da E12. Como no RNC, `VERIFICAR` (UI) se desdobra em
 * `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ`: as duas apontam para a **mesma** ação de
 * UI, e é assim que "uma tabela só" continua verdadeiro com dois destinos —
 * `acoesDisponiveisRac` segue oferecendo um botão. A resposta "Eficaz?" na
 * verificação escolhe qual transição a action pede.
 *
 * **`CONCLUIR_ACAO` NÃO entra aqui.** Marcar uma linha do plano concluída muda
 * `RacAcao.concluida`, não `Rac.status` — como `CORRIGIR` no RNC. Acrescentá-la
 * faria a conclusão de ação gravar `status`, que é a reabertura pela porta dos
 * fundos que §4 proíbe. `TRANSICOES_RAC` fica com **5** linhas.
 *
 * A assinatura é `transicaoRac(acao, ctx)`, não `(status, acao, papel)`: `papel`
 * sozinho não serve para o tratamento, autorizado pela **pessoa** designada
 * (`ehResponsavelProcesso`).
 *
 * Valores puros: sem sessão, sem banco, sem relógio.
 */

import { StatusRac } from '../enums';
import { AcaoRac, podeExecutarRac, type ContextoAcaoRac } from './acoes-rac';

/**
 * As transições do ciclo de vida do RAC (§4 do módulo). Const object + type
 * derivado — mesma forma dos enums do core e de `AcaoRac`.
 *
 * `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ` desdobram a ação de UI `VERIFICAR`;
 * `CONCLUIR_ACAO` (marcar linha do plano) **não** é transição.
 */
export const AcaoTransicaoRac = {
  TRATAR: 'TRATAR',
  CONCLUIR: 'CONCLUIR',
  VERIFICAR_EFICAZ: 'VERIFICAR_EFICAZ',
  VERIFICAR_INEFICAZ: 'VERIFICAR_INEFICAZ',
  CANCELAR: 'CANCELAR',
} as const;
export type AcaoTransicaoRac = (typeof AcaoTransicaoRac)[keyof typeof AcaoTransicaoRac];

/**
 * A transição pedida não é permitida nesta combinação de papel, estado e pessoa.
 *
 * `name` próprio, como `ErroTransicao` do RNC: é por ele que o erro se distingue
 * de um `Error` genérico depois de atravessar a fronteira da server action, que o
 * converte em `ErroAutorizacao`.
 */
export class ErroTransicaoRac extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroTransicaoRac';
  }
}

/** Uma linha da tabela: quem autoriza a transição, e onde ela termina. */
type RegraTransicaoRac = {
  /** A ação da matriz §9 que governa esta transição (`acoes-rac.ts`). */
  acaoUi: AcaoRac;
  /** O estado resultante. */
  destino: StatusRac;
};

/**
 * As cinco transições. Exaustiva por tipo (`Record<AcaoTransicaoRac, …>`): uma
 * ação nova sem linha aqui **quebra a compilação**, em vez de devolver `undefined`
 * e gravar um `status` vazio na coluna.
 *
 * Não há estado de origem nesta tabela — a origem é responsabilidade de
 * `acoes-rac.ts`, que já a conhece por status. Repeti-la aqui seria a segunda
 * fonte da mesma regra. As duas verificações apontam para a **mesma** `acaoUi`
 * (`VERIFICAR`) e diferem só no destino.
 */
const TRANSICOES_RAC: Record<AcaoTransicaoRac, RegraTransicaoRac> = {
  [AcaoTransicaoRac.TRATAR]: {
    acaoUi: AcaoRac.TRATAR,
    destino: StatusRac.EM_TRATAMENTO,
  },
  [AcaoTransicaoRac.CONCLUIR]: {
    acaoUi: AcaoRac.CONCLUIR,
    destino: StatusRac.AGUARDANDO_VERIFICACAO,
  },
  [AcaoTransicaoRac.VERIFICAR_EFICAZ]: {
    acaoUi: AcaoRac.VERIFICAR,
    destino: StatusRac.ENCERRADO_EFICAZ,
  },
  [AcaoTransicaoRac.VERIFICAR_INEFICAZ]: {
    acaoUi: AcaoRac.VERIFICAR,
    destino: StatusRac.ENCERRADO_INEFICAZ,
  },
  [AcaoTransicaoRac.CANCELAR]: {
    acaoUi: AcaoRac.CANCELAR,
    destino: StatusRac.CANCELADO,
  },
};

/**
 * A ação da matriz §9 que governa esta transição.
 *
 * Exportada porque é o que liga as duas tabelas: quem quiser saber se o botão
 * aparece pergunta a `acoesDisponiveisRac`; quem quiser autorizar pergunta a
 * `podeExecutarRac(acaoDeUiRac(t), ctx)`.
 */
export function acaoDeUiRac(acao: AcaoTransicaoRac): AcaoRac {
  return TRANSICOES_RAC[acao].acaoUi;
}

/**
 * O estado resultante da transição, **sem** verificar autorização.
 *
 * Existe separada de `transicaoRac` para a tela anunciar o resultado antes de
 * executá-lo — a confirmação de irreversibilidade do encerramento (§7.3, E12) e o
 * aviso de que a etapa 2 leva o RAC para verificação. Quem grava usa
 * `transicaoRac`, que autoriza.
 */
export function destinoDeRac(acao: AcaoTransicaoRac): StatusRac {
  return TRANSICOES_RAC[acao].destino;
}

/**
 * O estado resultante da ação, **se** esta pessoa puder executá-la agora.
 *
 * A autorização é a de `acoes-rac.ts` — a mesma que a UI lê para montar os botões.
 * Estado sem ação nesta fase não passa por aqui porque a tabela de lá não lista
 * ação nenhuma para ele.
 *
 * @throws `ErroTransicaoRac` quando a combinação de ação, papel, estado e pessoa
 *   não é permitida. Lançar (em vez de devolver `null`) é deliberado: o retorno de
 *   sucesso é o próprio destino, que vai direto para o `data` do `updateMany`.
 */
export function transicaoRac(acao: AcaoTransicaoRac, ctx: ContextoAcaoRac): StatusRac {
  const regra = TRANSICOES_RAC[acao];

  if (!regra || !podeExecutarRac(regra.acaoUi, ctx)) {
    throw new ErroTransicaoRac(`Transição ${acao} não permitida a partir de ${ctx.status}.`);
  }

  return regra.destino;
}
