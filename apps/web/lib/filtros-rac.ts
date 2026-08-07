import { FormaDeteccao, StatusRac } from '@rnc/core';

/**
 * Filtros da lista de RAC (§7.5 do módulo) — E11 · T11.2–T11.5.
 *
 * Espelha `lib/filtros-rnc.ts`: `lerFiltroRac` traduz a query da URL num
 * `FiltroRac` normalizado, e `whereFiltroRac` traduz esse filtro na cláusula do
 * Prisma. A lista do RAC tem os filtros de **status** e **forma de detecção**
 * (§7.5 — "filtro por forma de detecção entra como coluna/filtro próprio") mais a
 * busca por número.
 *
 * A regra que atravessa o módulo é a **tolerância**: valor que não faz sentido é
 * ignorado, nunca lançado — a lista não pode cair com um 500 por `?status=X`.
 */

/** Tamanho da página da lista de RAC — o mesmo do RNC. */
export const TAMANHO_PAGINA_RAC = 20;

/** Os filtros de §7.5, já normalizados. Campo ausente = não filtrado. */
export type FiltroRac = {
  status?: StatusRac;
  formaDeteccao?: FormaDeteccao;
  /** Trecho do número digitado na busca. */
  numero?: string;
  /** Página pedida, 1-based e sempre >= 1. */
  pagina: number;
};

/** O formato do `searchParams` do App Router, já resolvido. */
export type QueryListaRac = Record<string, string | string[] | undefined>;

/** Primeiro valor do parâmetro, aparado. Repetido na URL (`?a=1&a=2`) vira array. */
function texto(bruto: string | string[] | undefined): string | undefined {
  const valor = Array.isArray(bruto) ? bruto[0] : bruto;
  if (typeof valor !== 'string') return undefined;
  const aparado = valor.trim();
  return aparado === '' ? undefined : aparado;
}

/** O valor só passa se pertencer ao enum — senão é como se não tivesse vindo. */
function doEnum<T extends string>(
  bruto: string | string[] | undefined,
  valores: readonly T[],
): T | undefined {
  const valor = texto(bruto);
  if (valor === undefined) return undefined;
  return valores.includes(valor as T) ? (valor as T) : undefined;
}

/** Página pedida, sempre >= 1 (0/NaN cairiam para 1 — não derrubam a lista). */
function paginaDe(bruto: string | string[] | undefined): number {
  const valor = texto(bruto);
  if (valor === undefined) return 1;
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero < 1) return 1;
  return numero;
}

/** Lê a query da URL, descartando em silêncio tudo o que não faz sentido. */
export function lerFiltroRac(query: QueryListaRac): FiltroRac {
  return {
    status: doEnum(query.status, Object.values(StatusRac)),
    formaDeteccao: doEnum(query.forma, Object.values(FormaDeteccao)),
    numero: texto(query.numero),
    pagina: paginaDe(query.pagina),
  };
}

/**
 * A cláusula que os filtros produzem.
 *
 * Estruturalmente compatível com `RacWhereInput`, sem importar o tipo gerado (que
 * traria a camada de dados para um módulo puro), como `WhereFiltroRnc`.
 */
export type WhereFiltroRac = {
  status?: StatusRac;
  formaDeteccao?: FormaDeteccao;
  numero?: { contains: string; mode: 'insensitive' };
};

/** O filtro como cláusula do Prisma. Chave ausente significa "não filtrei". */
export function whereFiltroRac(filtro: FiltroRac): WhereFiltroRac {
  const where: WhereFiltroRac = {};

  if (filtro.status !== undefined) where.status = filtro.status;
  if (filtro.formaDeteccao !== undefined) where.formaDeteccao = filtro.formaDeteccao;
  if (filtro.numero !== undefined) {
    where.numero = { contains: filtro.numero, mode: 'insensitive' };
  }

  return where;
}

/** Quantos registros pular para chegar à página pedida. */
export function skipDaPaginaRac(pagina: number): number {
  return (pagina - 1) * TAMANHO_PAGINA_RAC;
}

/** Total de páginas para um total de registros (mínimo 1, para a lista vazia). */
export function totalDePaginasRac(total: number): number {
  return Math.max(1, Math.ceil(total / TAMANHO_PAGINA_RAC));
}
