/**
 * Partição dos `StatusRnc` em "em aberto" e "encerrado" (E3).
 *
 * O escopo §3 já dizia que `ENCERRADA_EFICAZ`, `ENCERRADA_INEFICAZ` e
 * `CANCELADA` são terminais e que não existe reabertura — mas até aqui nada no
 * domínio sabia disso. Este módulo introduz esse vocabulário porque o aviso de
 * inativação de setor (§5.10) precisa contar "RNC em aberto", e contar RNC já
 * encerrada faria todo setor antigo pedir confirmação para sempre.
 *
 * É também o lugar onde a máquina de estados vai nascer: `transicao()` (E7 ·
 * T7.4) entra neste mesmo diretório e reusa esta partição, em vez de reescrever
 * "quais status ainda estão vivos" pela segunda vez.
 *
 * **A classificação é exaustiva de propósito.** `CLASSIFICACAO` é um
 * `Record<StatusRnc, …>`: acrescentar um membro ao enum sem classificá-lo
 * **quebra a compilação**. Sem isso um status novo cairia silenciosamente do
 * lado errado — e o erro só apareceria como uma contagem errada em produção,
 * que é exatamente o tipo de coisa que ninguém liga ao commit que a causou.
 *
 * Valores puros: sem I/O, sem banco.
 */

import { StatusRnc } from '../enums';

/** Os dois lados da partição. */
type LadoDoCiclo = 'EM_ABERTO' | 'ENCERRADO';

/**
 * Classificação de cada status. Exaustiva por tipo — ver nota do módulo.
 *
 * `CANCELADA` conta como **encerrada**: para o aviso de setor, uma RNC
 * cancelada não é trabalho pendente de ninguém.
 */
const CLASSIFICACAO: Record<StatusRnc, LadoDoCiclo> = {
  [StatusRnc.ABERTA]: 'EM_ABERTO',
  [StatusRnc.EM_TRATATIVA]: 'EM_ABERTO',
  [StatusRnc.AGUARDANDO_VERIFICACAO]: 'EM_ABERTO',
  [StatusRnc.ENCERRADA_EFICAZ]: 'ENCERRADO',
  [StatusRnc.ENCERRADA_INEFICAZ]: 'ENCERRADO',
  [StatusRnc.CANCELADA]: 'ENCERRADO',
};

/** Todos os status de um dos lados, na ordem em que aparecem no enum. */
function statusDoLado(lado: LadoDoCiclo): readonly StatusRnc[] {
  return Object.values(StatusRnc).filter((status) => CLASSIFICACAO[status] === lado);
}

/**
 * RNC ainda viva: `ABERTA`, `EM_TRATATIVA`, `AGUARDANDO_VERIFICACAO`.
 *
 * É esta constante que vira `status: { in: STATUS_EM_ABERTO }` no `where` do
 * Prisma — quem consulta importa daqui em vez de reescrever a lista.
 */
export const STATUS_EM_ABERTO: readonly StatusRnc[] = statusDoLado('EM_ABERTO');

/** RNC terminal: `ENCERRADA_EFICAZ`, `ENCERRADA_INEFICAZ`, `CANCELADA`. */
export const STATUS_ENCERRADOS: readonly StatusRnc[] = statusDoLado('ENCERRADO');

/** `true` para RNC que ainda está em andamento. */
export function ehStatusEmAberto(status: StatusRnc): boolean {
  return CLASSIFICACAO[status] === 'EM_ABERTO';
}

/** `true` para RNC que já terminou (encerrada ou cancelada). */
export function ehStatusEncerrado(status: StatusRnc): boolean {
  return CLASSIFICACAO[status] === 'ENCERRADO';
}
