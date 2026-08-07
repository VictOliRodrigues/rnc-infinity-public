/**
 * Derivação "Parado há" do RAC (E11 · T11.2–T11.5) — espelha `estado/parado.ts`
 * do RNC (§7.5 do módulo: a lista do RAC tem a mesma coluna "Parado há").
 *
 * `instanteParadaRac` responde "desde quando", por status. A contagem de dias é
 * **reusada** do RNC — quem precisa dela importa `diasParados` de
 * `@rnc/core/estado/parado` (ou do barrel), onde ela já mora: o cálculo de
 * períodos de 24h não muda entre os dois documentos, e duplicá-lo (ou
 * reexportá-lo aqui) criaria uma segunda fonte da mesma regra — e um conflito de
 * re-export no barrel.
 *
 * | Status                   | Parado desde                              | Esperando       |
 * |--------------------------|-------------------------------------------|-----------------|
 * | `ABERTO`                 | `dataAbertura`                            | o responsável   |
 * | `EM_TRATAMENTO`          | `dataAbertura`                            | o responsável   |
 * | `AGUARDANDO_VERIFICACAO` | `assinadoResponsavelProcessoEm` → `dataAbertura` | o RGQ    |
 * | encerrados (3)           | `null`                                    | ninguém         |
 *
 * `EM_TRATAMENTO` conta da abertura porque o responsável pelo processo é designado
 * **na abertura** (§7.1) — não há uma etapa de designação separada que reinicie o
 * relógio, como a designação faz no RNC. O RAC não guarda o instante em que a
 * etapa 1 terminou, então a espera do tratamento se mede desde que o RAC nasceu.
 *
 * A classificação é exaustiva por tipo (`Record<StatusRac, …>`), como no RNC: um
 * status novo sem linha quebra a compilação em vez de fazer a coluna mentir. O
 * fallback para `dataAbertura` (nunca anulável) protege contra carimbo nulo de uma
 * linha inconsistente — conservador, nunca subestima a espera.
 *
 * Valores puros: o "agora" é sempre injetado — nada aqui lê o relógio.
 */

import { StatusRac } from '../enums';

/** Os carimbos que a derivação do RAC consulta — e só eles. */
export type MarcosRac = {
  status: StatusRac;
  dataAbertura: Date;
  /** Carimbo da etapa 2 (§7.2); nulo até o responsável pelo processo assinar. */
  assinadoResponsavelProcessoEm?: Date | null;
};

/**
 * Qual carimbo conta em cada status, com os fallbacks em cascata.
 *
 * Exaustivo por tipo — ver nota do módulo.
 */
const REFERENCIA_RAC: Record<StatusRac, (marcos: MarcosRac) => Date | null> = {
  [StatusRac.ABERTO]: (marcos) => marcos.dataAbertura,
  [StatusRac.EM_TRATAMENTO]: (marcos) => marcos.dataAbertura,

  [StatusRac.AGUARDANDO_VERIFICACAO]: (marcos) =>
    marcos.assinadoResponsavelProcessoEm ?? marcos.dataAbertura,

  [StatusRac.ENCERRADO_EFICAZ]: () => null,
  [StatusRac.ENCERRADO_INEFICAZ]: () => null,
  [StatusRac.CANCELADO]: () => null,
};

/**
 * Desde quando este RAC está parado — ou `null` quando o ciclo já terminou.
 *
 * Status fora do enum (dado corrompido) cai na abertura, o valor conservador:
 * melhor mostrar um tempo maior do que o real do que sumir com a linha ou estourar
 * a renderização da lista.
 */
export function instanteParadaRac(marcos: MarcosRac): Date | null {
  const escolher = REFERENCIA_RAC[marcos.status];
  if (escolher === undefined) return marcos.dataAbertura ?? null;
  return escolher(marcos);
}
