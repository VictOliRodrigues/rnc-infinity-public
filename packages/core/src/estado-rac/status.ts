/**
 * Partição dos `StatusRac` em "em aberto" e "encerrado" (E12).
 *
 * **Espelho de `estado/status.ts` do RNC.** §4 do módulo já dizia que
 * `ENCERRADO_EFICAZ`, `ENCERRADO_INEFICAZ` e `CANCELADO` são terminais e que não
 * existe reabertura — mas até aqui nada no domínio do RAC sabia disso. Este módulo
 * introduz o vocabulário porque a **guarda do cancelamento** (§9: "qualquer não
 * encerrado") precisa dele, tanto na server action quanto no `where` do
 * `updateMany` do `@rnc/db` (`status: { in: [...STATUS_RAC_EM_ABERTO] }`).
 *
 * **A classificação é exaustiva de propósito.** `CLASSIFICACAO` é um
 * `Record<StatusRac, …>`: acrescentar um membro ao enum sem classificá-lo
 * **quebra a compilação**, em vez de deixá-lo cair silenciosamente do lado errado
 * e fazer a guarda do cancelamento mentir.
 *
 * Valores puros: sem I/O, sem banco.
 */

import { StatusRac } from '../enums';

/** Os dois lados da partição. */
type LadoDoCicloRac = 'EM_ABERTO' | 'ENCERRADO';

/**
 * Classificação de cada status. Exaustiva por tipo — ver nota do módulo.
 *
 * `CANCELADO` conta como **encerrado**: cancelar de novo um RAC já cancelado é
 * bloqueado, tanto pela guarda quanto no banco.
 */
const CLASSIFICACAO: Record<StatusRac, LadoDoCicloRac> = {
  [StatusRac.ABERTO]: 'EM_ABERTO',
  [StatusRac.EM_TRATAMENTO]: 'EM_ABERTO',
  [StatusRac.AGUARDANDO_VERIFICACAO]: 'EM_ABERTO',
  [StatusRac.ENCERRADO_EFICAZ]: 'ENCERRADO',
  [StatusRac.ENCERRADO_INEFICAZ]: 'ENCERRADO',
  [StatusRac.CANCELADO]: 'ENCERRADO',
};

/** Todos os status de um dos lados, na ordem em que aparecem no enum. */
function statusDoLado(lado: LadoDoCicloRac): readonly StatusRac[] {
  return Object.values(StatusRac).filter((status) => CLASSIFICACAO[status] === lado);
}

/**
 * RAC ainda vivo: `ABERTO`, `EM_TRATAMENTO`, `AGUARDANDO_VERIFICACAO`.
 *
 * É esta constante que vira `status: { in: [...STATUS_RAC_EM_ABERTO] }` no `where`
 * do cancelamento — quem consulta importa daqui em vez de reescrever a lista (a
 * constante é `readonly`; o Prisma exige array mutável, então quem usa espalha na
 * fronteira, como no RNC).
 */
export const STATUS_RAC_EM_ABERTO: readonly StatusRac[] = statusDoLado('EM_ABERTO');

/** RAC terminal: `ENCERRADO_EFICAZ`, `ENCERRADO_INEFICAZ`, `CANCELADO`. */
export const STATUS_RAC_ENCERRADOS: readonly StatusRac[] = statusDoLado('ENCERRADO');

/** `true` para RAC que ainda está em andamento. */
export function ehStatusRacEmAberto(status: StatusRac): boolean {
  return CLASSIFICACAO[status] === 'EM_ABERTO';
}

/** `true` para RAC que já terminou (encerrado ou cancelado). */
export function ehStatusRacEncerrado(status: StatusRac): boolean {
  return CLASSIFICACAO[status] === 'ENCERRADO';
}
