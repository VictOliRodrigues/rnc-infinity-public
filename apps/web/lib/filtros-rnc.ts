import { StatusRnc, TipoNaoConformidade } from '@rnc/core';

import { fimDoDiaEmSaoPaulo, inicioDoDiaEmSaoPaulo } from './format';

/**
 * Filtros da lista de RNC (escopo §5.2) — E5 · T5.2.
 *
 * Dois passos, os dois puros: `lerFiltro` traduz a query string da URL
 * (`searchParams` do App Router) num `FiltroLista` normalizado, e `whereFiltro`
 * traduz esse filtro na cláusula do Prisma.
 *
 * **A regra que atravessa o módulo é a tolerância.** A query é entrada do
 * usuário: URL editada à mão, link antigo colado, marcador de outra versão da
 * tela. Valor que não faz sentido é **ignorado**, nunca lançado — a lista é a
 * tela inicial do sistema e derrubá-la com um 500 por causa de
 * `?status=INVENTADO` tiraria todo mundo do ar por um caractere digitado.
 *
 * **O filtro de setor tem `OR` próprio** (setor do emitente **ou** do
 * responsável, porque as duas pontas interessam a quem acompanha um setor). É
 * exatamente por isso que `lib/consulta-rnc.ts` compõe com `AND` e nunca por
 * espalhamento: `{ ...whereVisibilidade(u), ...whereFiltro(f) }` faria este `OR`
 * sobrescrever o da visibilidade e apagar a regra de segurança em silêncio,
 * justamente quando alguém filtrasse por setor.
 */

/** Tamanho da página da lista (§9: "paginada desde o primeiro dia"). */
export const TAMANHO_PAGINA = 20;

/** Os filtros de §5.2, já normalizados. Campo ausente = não filtrado. */
export type FiltroLista = {
  status?: StatusRnc;
  tipo?: TipoNaoConformidade;
  setorId?: string;
  /** Início do período, data civil ISO `AAAA-MM-DD`. */
  de?: string;
  /** Fim do período, data civil ISO `AAAA-MM-DD`. */
  ate?: string;
  /** Trecho do número digitado na busca. */
  numero?: string;
  /** Página pedida, 1-based e sempre >= 1. */
  pagina: number;
};

/** O formato do `searchParams` do App Router, já resolvido. */
export type QueryLista = Record<string, string | string[] | undefined>;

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

/**
 * Página pedida, sempre >= 1.
 *
 * `pagina` alimenta `skip: (pagina - 1) * TAMANHO_PAGINA`. Um `0` viraria
 * `skip: -20` (erro do Prisma) e um `NaN` viraria `skip: NaN` — os dois derrubam
 * a tela inicial por causa de um caractere na URL.
 */
function paginaDe(bruto: string | string[] | undefined): number {
  const valor = texto(bruto);
  if (valor === undefined) return 1;

  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero < 1) return 1;
  return numero;
}

/** Data civil só passa se produzir um limite de dia real (`2026-02-31` não). */
function dataCivil(bruto: string | string[] | undefined): string | undefined {
  const valor = texto(bruto);
  if (valor === undefined) return undefined;
  return inicioDoDiaEmSaoPaulo(valor) === null ? undefined : valor;
}

/** Lê a query da URL, descartando em silêncio tudo o que não faz sentido. */
export function lerFiltro(query: QueryLista): FiltroLista {
  return {
    status: doEnum(query.status, Object.values(StatusRnc)),
    tipo: doEnum(query.tipo, Object.values(TipoNaoConformidade)),
    setorId: texto(query.setor),
    de: dataCivil(query.de),
    ate: dataCivil(query.ate),
    numero: texto(query.numero),
    pagina: paginaDe(query.pagina),
  };
}

/**
 * A cláusula que os filtros produzem.
 *
 * Escrita à mão, e não como `Record<string, unknown>` nem importando
 * `Prisma.RncWhereInput`: o tipo frouxo não seria aceito no `where` do Prisma
 * (todo campo viraria `unknown`), e importar o tipo gerado traria a camada de
 * dados para dentro de um módulo puro. Esta forma é **estruturalmente**
 * compatível com o `RncWhereInput`, que é o que o Prisma exige.
 */
export type WhereFiltroRnc = {
  status?: StatusRnc;
  tipos?: { has: TipoNaoConformidade };
  numero?: { contains: string; mode: 'insensitive' };
  dataAbertura?: { gte?: Date; lte?: Date };
  OR?: Array<{ emitenteSetorId: string } | { responsavelSetorId: string }>;
};

/**
 * O filtro como cláusula do Prisma.
 *
 * Chave ausente significa "não filtrei". Nunca escreve uma chave com valor
 * `undefined`: no Prisma isso é inofensivo, mas apaga a diferença entre "não
 * filtrei" e "filtrei por nada" para quem lê o `where` — inclusive em teste.
 */
export function whereFiltro(filtro: FiltroLista): WhereFiltroRnc {
  const where: WhereFiltroRnc = {};

  if (filtro.status !== undefined) {
    where.status = filtro.status;
  }

  if (filtro.tipo !== undefined) {
    // `tipos` é lista no schema (múltipla escolha do FOR 004), então a condição
    // é `has` e não igualdade: uma RNC marcada como "provedores externos" E
    // "produto/serviço" precisa aparecer nos dois filtros.
    where.tipos = { has: filtro.tipo };
  }

  if (filtro.setorId !== undefined) {
    // Os dois lados do documento. Filtrar só por `emitenteSetorId` esconderia
    // do líder as RNC que caíram no colo do setor dele — justamente as que ele
    // precisa acompanhar.
    where.OR = [
      { emitenteSetorId: filtro.setorId },
      { responsavelSetorId: filtro.setorId },
    ];
  }

  // Limites de DIA INTEIRO no fuso de São Paulo — ver `lib/format.ts`. Sem
  // início não há piso, sem fim não há teto: "de 01/07 em diante" precisa
  // incluir a RNC aberta hoje.
  const periodo: { gte?: Date; lte?: Date } = {};
  const piso = filtro.de === undefined ? null : inicioDoDiaEmSaoPaulo(filtro.de);
  const teto = filtro.ate === undefined ? null : fimDoDiaEmSaoPaulo(filtro.ate);

  if (piso !== null) periodo.gte = piso;
  if (teto !== null) periodo.lte = teto;
  if (Object.keys(periodo).length > 0) where.dataAbertura = periodo;

  if (filtro.numero !== undefined) {
    // O número é `0007/2026`: quem procura digita o sequencial ou o ano, quase
    // nunca a string inteira. `contains` é o que faz a busca ser útil no balcão.
    where.numero = { contains: filtro.numero, mode: 'insensitive' };
  }

  return where;
}

/** Quantos registros pular para chegar à página pedida. */
export function skipDaPagina(pagina: number): number {
  return (pagina - 1) * TAMANHO_PAGINA;
}

/** Total de páginas para um total de registros (mínimo 1, para a lista vazia). */
export function totalDePaginas(total: number): number {
  return Math.max(1, Math.ceil(total / TAMANHO_PAGINA));
}
