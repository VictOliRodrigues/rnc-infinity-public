/**
 * Derivação "Parado há" (E5 · T5.2) — escopo §5.2.
 *
 * A coluna "Parado há" é **calculada dos carimbos que já existem**
 * (`dataAbertura`, `designadoEm`, `assinadoResponsavelEm`), não é campo novo. É
 * ela que dá a noção de urgência da lista, porque a v1 não tem prazo formal
 * (§12): o sistema não sabe o que é "atrasado", só há quanto tempo ninguém mexe.
 *
 * `instanteParada` responde "desde quando", por status:
 *
 * | Status                   | Parado desde                          | Esperando       |
 * |--------------------------|---------------------------------------|-----------------|
 * | `ABERTA`                 | `dataAbertura`                        | designação      |
 * | `EM_TRATATIVA`           | `designadoEm` → `dataAbertura`        | o responsável   |
 * | `AGUARDANDO_VERIFICACAO` | `assinadoResponsavelEm` → `designadoEm` → `dataAbertura` | o RGQ |
 * | encerrados (3)           | `null`                                | ninguém         |
 *
 * **A classificação é exaustiva de propósito** — `Record<StatusRnc, …>`, mesma
 * técnica de `status.ts`: acrescentar um membro ao enum sem classificá-lo quebra
 * a compilação, em vez de deixá-lo cair silenciosamente do lado errado e fazer a
 * coluna mentir.
 *
 * **Os fallbacks existem por causa do schema.** `designadoEm` e
 * `assinadoResponsavelEm` são anuláveis: uma linha inconsistente (importação,
 * cutover, bug antigo) não pode derrubar a tela nem mostrar "parado há 56 anos"
 * pela conversão de `null` para a época Unix. O tempo cai para o carimbo
 * anterior — conservador (nunca subestima a espera) e sempre existente, porque
 * `dataAbertura` não é anulável.
 *
 * **`null` significa "não está parada"**, e não "não sei desde quando": o ciclo
 * terminou e a coluna mostra um traço, não um contador que cresce para sempre.
 *
 * As **faixas de urgência** (o que é "muito tempo") não moram aqui: são decisão
 * de produto e vivem em `apps/web/lib/parado.ts` (`FAIXAS_PARADO`). O core diz
 * há quanto tempo está parado; a web diz se isso é grave.
 *
 * Valores puros: o "agora" é sempre injetado — nada aqui lê o relógio.
 */

import { StatusRnc } from '../enums';

/** Os carimbos que a derivação consulta — e só eles. */
export type MarcosRnc = {
  status: StatusRnc;
  dataAbertura: Date;
  designadoEm?: Date | null;
  assinadoResponsavelEm?: Date | null;
};

/** Milissegundos de um período completo de 24 horas. */
const UM_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Qual carimbo conta em cada status, com os fallbacks em cascata.
 *
 * Exaustivo por tipo — ver nota do módulo.
 */
const REFERENCIA: Record<StatusRnc, (marcos: MarcosRnc) => Date | null> = {
  [StatusRnc.ABERTA]: (marcos) => marcos.dataAbertura,

  // A espera passou a ser do responsável designado: contar da abertura culparia
  // a fila da qualidade por um tempo que já não é dela.
  [StatusRnc.EM_TRATATIVA]: (marcos) => marcos.designadoEm ?? marcos.dataAbertura,

  [StatusRnc.AGUARDANDO_VERIFICACAO]: (marcos) =>
    marcos.assinadoResponsavelEm ?? marcos.designadoEm ?? marcos.dataAbertura,

  [StatusRnc.ENCERRADA_EFICAZ]: () => null,
  [StatusRnc.ENCERRADA_INEFICAZ]: () => null,
  [StatusRnc.CANCELADA]: () => null,
};

/**
 * Desde quando esta RNC está parada — ou `null` quando o ciclo já terminou.
 *
 * Status fora do enum (dado corrompido) cai na abertura, que é o valor
 * conservador: melhor mostrar um tempo maior do que o real do que sumir com a
 * linha ou estourar a renderização da lista inteira.
 */
export function instanteParada(marcos: MarcosRnc): Date | null {
  const escolher = REFERENCIA[marcos.status];
  if (escolher === undefined) return marcos.dataAbertura ?? null;
  return escolher(marcos);
}

/**
 * Quantos períodos **completos** de 24 horas se passaram entre os dois instantes.
 *
 * Não conta dia civil de propósito: isso exigiria fuso, e o core não conhece
 * fuso (mesma razão de `datas.ts` tratar data civil como string).
 *
 * Nunca negativo. Relógio de servidor errado ou carimbo no futuro devolvem `0`:
 * "parado há -1 dia" não significa nada na tela, e um número negativo ainda
 * passaria pela faixa de urgência como se fosse recente.
 */
export function diasParados(desde: Date, agora: Date): number {
  const decorrido = agora.getTime() - desde.getTime();
  if (!Number.isFinite(decorrido) || decorrido <= 0) return 0;
  return Math.floor(decorrido / UM_DIA_MS);
}
