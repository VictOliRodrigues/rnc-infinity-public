/**
 * Máquina de estados (E7 · T7.4) — a **única** fonte do estado resultante.
 *
 * `estado/acoes.ts` (E5) responde *"que ação esta pessoa pode executar"*. Faltava
 * a outra metade: *"que estado resulta"*. Até E6 essa resposta não existia no
 * domínio — estava escrita como literal dentro de cada `updateMany` de
 * `packages/db/src/rnc.ts`, o que fazia "a tabela do core diz `EM_TRATATIVA`, o
 * `updateMany` também diz" serem duas fontes para o mesmo fato.
 *
 * | Ação (`AcaoTransicao`) | Ação de UI  | De                       | Para                     | Quem        |
 * |------------------------|-------------|--------------------------|--------------------------|-------------|
 * | `DESIGNAR`             | `DESIGNAR`  | `ABERTA`                 | `EM_TRATATIVA`           | RGQ         |
 * | `REDESIGNAR`           | `REDESIGNAR`| `EM_TRATATIVA`           | `EM_TRATATIVA`           | RGQ         |
 * | `TRATAR`               | `TRATAR`    | `EM_TRATATIVA`           | `AGUARDANDO_VERIFICACAO` | designado   |
 * | `VERIFICAR_EFICAZ`     | `VERIFICAR` | `AGUARDANDO_VERIFICACAO` | `ENCERRADA_EFICAZ`       | RGQ         |
 * | `VERIFICAR_INEFICAZ`   | `VERIFICAR` | `AGUARDANDO_VERIFICACAO` | `ENCERRADA_INEFICAZ`     | RGQ         |
 * | `CANCELAR`             | `CANCELAR`  | qualquer não encerrado   | `CANCELADA`              | RGQ         |
 *
 * Três decisões que sustentam este módulo:
 *
 * **1. A assinatura é `transicao(acao, ctx)`, não `transicao(status, acao, papel)`.**
 * O template antigo do reference doc sugeria o segundo, e ele **não serve**:
 * `TRATAR` é autorizada pela **pessoa** designada, não pelo papel (T6.4) — o líder
 * designado trata por ser a pessoa, e o RGQ que não é o responsável não trata.
 * `ContextoAcao` (`{ papel, status, ehResponsavel }`) já é o vocabulário da tabela
 * desde E5; reusá-lo é o que permite delegar a guarda em vez de reescrevê-la.
 *
 * **2. A guarda é delegada a `podeExecutar`, nunca reescrita.** Cada
 * `AcaoTransicao` declara **a ação de UI que a governa** e **o status de destino**;
 * quem decide se pode é a tabela de `acoes.ts`. Uma segunda tabela de
 * papéis/estados aqui dentro seria exatamente a divergência que T7.4 existe para
 * acabar: alguém corrigiria uma e esqueceria a outra, e o servidor passaria a
 * permitir o que a tela esconde (ou o contrário).
 *
 * **3. Estado terminal não tem saída — e isso não é regra escrita aqui.** É
 * consequência de a tabela de `acoes.ts` não listar ação nenhuma para
 * `ENCERRADA_EFICAZ`, `ENCERRADA_INEFICAZ` e `CANCELADA` (§3, sem reabertura).
 * Repetir a proibição neste módulo criaria a segunda cópia dela.
 *
 * `AcaoRnc.VERIFICAR` é **uma só** na UI; é aqui que ela se desdobra em
 * `VERIFICAR_EFICAZ`/`VERIFICAR_INEFICAZ` conforme a resposta de "solução
 * adequada" (§5.7). As duas apontam para a mesma ação de UI — é assim que "uma
 * tabela só" continua verdadeiro com duas saídas, sem que `acoesDisponiveis`
 * passe a oferecer dois botões.
 *
 * Valores puros: sem sessão, sem banco, sem relógio.
 */

import { StatusRnc } from '../enums';
import { AcaoRnc, podeExecutar, type ContextoAcao } from './acoes';

/**
 * As transições do ciclo de vida (§3). Const object + type derivado — mesma
 * forma dos enums do core e de `AcaoRnc`.
 *
 * **Derivada de `AcaoRnc`, não paralela a ela.** A diferença é `VERIFICAR`, que
 * se parte em duas conforme a resposta do RGQ; as outras cinco são um-para-um.
 */
export const AcaoTransicao = {
  DESIGNAR: 'DESIGNAR',
  REDESIGNAR: 'REDESIGNAR',
  TRATAR: 'TRATAR',
  /** "Solução foi adequada?" = Sim (§5.7). */
  VERIFICAR_EFICAZ: 'VERIFICAR_EFICAZ',
  /** "Solução foi adequada?" = Não — exige o nº da RAC (§5.7). */
  VERIFICAR_INEFICAZ: 'VERIFICAR_INEFICAZ',
  CANCELAR: 'CANCELAR',
} as const;
export type AcaoTransicao = (typeof AcaoTransicao)[keyof typeof AcaoTransicao];

/**
 * A transição pedida não é permitida nesta combinação de papel, estado e pessoa.
 *
 * `name` próprio, como `ErroAutorizacao` e `ErroIntegridade`: é por ele que o
 * erro se distingue de um `Error` genérico depois de atravessar a fronteira da
 * server action.
 */
export class ErroTransicao extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroTransicao';
  }
}

/** Uma linha da tabela: quem autoriza a transição, e onde ela termina. */
type RegraTransicao = {
  /** A ação da matriz §6 que governa esta transição (`estado/acoes.ts`). */
  acaoUi: AcaoRnc;
  /** O estado resultante. */
  destino: StatusRnc;
};

/**
 * As seis transições. Exaustiva por tipo (`Record<AcaoTransicao, …>`): uma ação
 * nova sem linha aqui **quebra a compilação**, em vez de devolver `undefined` e
 * gravar um `status` vazio na coluna.
 *
 * Note que **não há estado de origem** nesta tabela. A origem é responsabilidade
 * de `acoes.ts`, que já a conhece por status — repeti-la aqui seria a segunda
 * fonte da mesma regra.
 */
const TRANSICOES: Record<AcaoTransicao, RegraTransicao> = {
  [AcaoTransicao.DESIGNAR]: {
    acaoUi: AcaoRnc.DESIGNAR,
    destino: StatusRnc.EM_TRATATIVA,
  },
  [AcaoTransicao.REDESIGNAR]: {
    // Origem e destino coincidem (§5.5): a redesignação troca a pessoa, não a
    // etapa.
    acaoUi: AcaoRnc.REDESIGNAR,
    destino: StatusRnc.EM_TRATATIVA,
  },
  [AcaoTransicao.TRATAR]: {
    acaoUi: AcaoRnc.TRATAR,
    destino: StatusRnc.AGUARDANDO_VERIFICACAO,
  },
  [AcaoTransicao.VERIFICAR_EFICAZ]: {
    // As duas verificações compartilham a ação de UI — ver nota do módulo.
    acaoUi: AcaoRnc.VERIFICAR,
    destino: StatusRnc.ENCERRADA_EFICAZ,
  },
  [AcaoTransicao.VERIFICAR_INEFICAZ]: {
    acaoUi: AcaoRnc.VERIFICAR,
    destino: StatusRnc.ENCERRADA_INEFICAZ,
  },
  [AcaoTransicao.CANCELAR]: {
    acaoUi: AcaoRnc.CANCELAR,
    destino: StatusRnc.CANCELADA,
  },
};

/**
 * A ação da matriz §6 que governa esta transição.
 *
 * Exportada porque é o que liga as duas tabelas: quem quiser saber se o botão
 * aparece pergunta a `acoesDisponiveis`; quem quiser autorizar pergunta a
 * `podeExecutar(acaoDeUi(t), ctx)`.
 */
export function acaoDeUi(acao: AcaoTransicao): AcaoRnc {
  return TRANSICOES[acao].acaoUi;
}

/**
 * O estado resultante da transição, **sem** verificar autorização.
 *
 * Existe separada de `transicao` para a tela poder anunciar o resultado antes de
 * executá-lo — é o que a confirmação de irreversibilidade de §5.7 mostra ("esta
 * RNC será encerrada como…"). Quem grava usa `transicao`, que autoriza.
 */
export function destinoDe(acao: AcaoTransicao): StatusRnc {
  return TRANSICOES[acao].destino;
}

/**
 * O estado resultante da ação, **se** esta pessoa puder executá-la agora.
 *
 * A autorização é a de `estado/acoes.ts` — a mesma que a UI lê para montar os
 * botões. Estado terminal não passa por aqui porque a tabela de lá não lista
 * ação nenhuma para ele (§3, sem reabertura), nem para o RGQ.
 *
 * @throws `ErroTransicao` quando a combinação de ação, papel, estado e pessoa
 *   não é permitida. Lançar (em vez de devolver `null`) é deliberado: o retorno
 *   de sucesso é o próprio destino, que vai direto para o `data` do `updateMany`
 *   — não há espaço para um valor "meio válido" nesse caminho.
 */
export function transicao(acao: AcaoTransicao, ctx: ContextoAcao): StatusRnc {
  const regra = TRANSICOES[acao];

  if (!regra || !podeExecutar(regra.acaoUi, ctx)) {
    // A mensagem nomeia estado E ação: é o que aparece no log quando alguém
    // chama a server action por fora da tela, e sem os dois não se descobre qual
    // combinação foi tentada.
    throw new ErroTransicao(
      `Transição ${acao} não permitida a partir de ${ctx.status}.`,
    );
  }

  return regra.destino;
}
