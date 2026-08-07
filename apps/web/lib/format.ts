/**
 * Helper ÚNICO de datas do projeto (rnc-web.md: "Datas: sempre via lib/format.ts").
 *
 * Toda data exibida na UI passa por aqui — nunca use `toLocaleString` solto nem
 * formate data em outro lugar. As funções são puras: recebem um instante
 * absoluto (`Date`) e fixam o fuso `America/Sao_Paulo` via `Intl`, sem ler o
 * relógio nem depender do fuso do host. Assim o "dia civil" bate com o horário
 * local do Brasil (UTC-3), não com UTC.
 */

import { ehDataIso } from '@rnc/core';

const FUSO = 'America/Sao_Paulo';
const LOCALE = 'pt-BR';

const formatadorData = new Intl.DateTimeFormat(LOCALE, {
  timeZone: FUSO,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const formatadorHora = new Intl.DateTimeFormat(LOCALE, {
  timeZone: FUSO,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Extrai um `type` de `formatToParts`, ignorando literais de separador. */
function parte(partes: Intl.DateTimeFormatPart[], tipo: Intl.DateTimeFormatPartTypes): string {
  return partes.find((p) => p.type === tipo)?.value ?? '';
}

/** `true` se o `Date` não representa um instante válido. */
function invalida(data: Date): boolean {
  return Number.isNaN(data.getTime());
}

/**
 * Formata uma data no padrão `dd/mm/aaaa` no fuso de São Paulo.
 * Data inválida devolve `''` (não lança).
 */
export function formatarData(data: Date): string {
  if (invalida(data)) return '';

  const partes = formatadorData.formatToParts(data);
  const dia = parte(partes, 'day');
  const mes = parte(partes, 'month');
  const ano = parte(partes, 'year');

  return `${dia}/${mes}/${ano}`;
}

/**
 * Data civil de São Paulo em ISO `AAAA-MM-DD` (E4).
 *
 * É o "hoje" de referência do sistema: alimenta o `max` do `<input type="date">`
 * na tela E a validação do Zod no servidor, com o mesmo valor nos dois lados
 * (o servidor é o que vale). Datas de dia inteiro trafegam como string ISO — ver
 * `@rnc/core/datas` para o porquê.
 *
 * Sai em ISO, e não em `dd/mm/aaaa`, porque o destino é **comparação**, não
 * exibição: em ISO a ordem lexicográfica é a ordem cronológica. Quem exibe é
 * `formatarData`.
 *
 * Note que `instante.toISOString().slice(0, 10)` NÃO serve: às 23:00 de São
 * Paulo o dia UTC já é o seguinte, e uma RNC aberta sobre o ocorrido de hoje
 * seria recusada como "futura".
 *
 * Instante inválido devolve `''` (não lança), como os demais formatadores.
 */
export function dataIsoEmSaoPaulo(instante: Date): string {
  if (invalida(instante)) return '';

  const partes = formatadorData.formatToParts(instante);
  const dia = parte(partes, 'day');
  const mes = parte(partes, 'month');
  const ano = parte(partes, 'year');

  return `${ano}-${mes}-${dia}`;
}

/**
 * Deslocamento de São Paulo em relação a UTC, em minutos, no instante dado.
 *
 * Calculado a partir do próprio `Intl` (e não fixado em `-180`) porque o
 * horário de verão brasileiro está suspenso, não abolido: se voltar, um offset
 * gravado na mão passaria a errar por uma hora durante quatro meses do ano — e
 * o sintoma seria a RNC aberta às 23h sumindo do filtro do próprio dia.
 */
function offsetSaoPauloMinutos(instante: Date): number {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: FUSO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instante);

  const comoUtc = Date.UTC(
    Number(parte(partes, 'year')),
    Number(parte(partes, 'month')) - 1,
    Number(parte(partes, 'day')),
    Number(parte(partes, 'hour')),
    Number(parte(partes, 'minute')),
    Number(parte(partes, 'second')),
  );

  // O `Intl` só chega ao segundo: comparar contra o instante COM milissegundos
  // devolveria um offset fracionário (−180,017 min para um teto em `.999`) e o
  // limite sairia deslocado por quase um segundo. O piso ao segundo é o que
  // mantém o offset inteiro.
  const instanteEmSegundos = Math.floor(instante.getTime() / 1000) * 1000;

  return (comoUtc - instanteEmSegundos) / 60000;
}

/**
 * Converte uma data civil ISO + hora local de São Paulo no instante absoluto.
 *
 * Duas passadas: a primeira estima o offset tratando o horário local como se
 * fosse UTC; a segunda o recalcula sobre o instante já corrigido, que é o que
 * acerta os dias de virada de horário de verão.
 *
 * `null` para data que não existe no calendário — ver `inicioDoDiaEmSaoPaulo`.
 */
function instanteEmSaoPaulo(
  iso: string,
  hora: number,
  minuto: number,
  segundo: number,
  milissegundo: number,
): Date | null {
  if (!ehDataIso(iso)) return null;

  // `slice` em vez de destructuring de `split`: com `noUncheckedIndexedAccess`
  // os elementos sairiam como `number | undefined`. O formato já foi validado
  // por `ehDataIso` — inclusive o calendário real (`2026-02-31` não passa).
  const ano = Number(iso.slice(0, 4));
  const mes = Number(iso.slice(5, 7));
  const dia = Number(iso.slice(8, 10));

  const comoSeFosseUtc = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo, milissegundo);

  const primeiroPalpite = comoSeFosseUtc - offsetSaoPauloMinutos(new Date(comoSeFosseUtc)) * 60000;
  const instante = comoSeFosseUtc - offsetSaoPauloMinutos(new Date(primeiroPalpite)) * 60000;

  return new Date(instante);
}

/**
 * Primeiro instante do dia civil de São Paulo (E5 · T5.2).
 *
 * É o piso do filtro de período da lista (§5.2). `new Date('2026-07-21')` **não
 * serve**: essa é a meia-noite de UTC, ou seja, 21:00 do dia 20 em São Paulo —
 * o filtro passaria a incluir as três últimas horas do dia anterior.
 *
 * Data inválida (formato errado ou dia que não existe, como `2026-02-31`)
 * devolve `null`, e não `Invalid Date`: `null` é o sinal que `whereFiltro` usa
 * para simplesmente ignorar o período. Uma `Invalid Date` repassada ao Prisma
 * derrubaria a consulta da tela inicial por causa de uma URL editada à mão.
 */
export function inicioDoDiaEmSaoPaulo(iso: string): Date | null {
  return instanteEmSaoPaulo(iso, 0, 0, 0, 0);
}

/**
 * Último instante do dia civil de São Paulo (E5 · T5.2).
 *
 * Teto do filtro de período, e o lugar do bug clássico: uma RNC aberta às 22:00
 * em São Paulo já é do dia seguinte em UTC. Com o teto em `T00:00Z` — ou mesmo
 * em `T23:59` de UTC — ela ficaria de fora de "de 21/07 até 21/07", e o emitente
 * concluiria que a RNC que ele mesmo abriu à noite sumiu do sistema.
 *
 * Fecha no último milissegundo do dia (`23:59:59.999`) para casar com o `lte` do
 * Prisma sem depender da precisão do `timestamp` do Postgres.
 */
export function fimDoDiaEmSaoPaulo(iso: string): Date | null {
  return instanteEmSaoPaulo(iso, 23, 59, 59, 999);
}

/**
 * Formata data e hora no padrão `dd/mm/aaaa HH:mm` (24h) no fuso de São Paulo.
 * Data inválida devolve `''` (não lança).
 */
export function formatarDataHora(data: Date): string {
  if (invalida(data)) return '';

  const partesHora = formatadorHora.formatToParts(data);
  const hora = parte(partesHora, 'hour');
  const minuto = parte(partesHora, 'minute');

  return `${formatarData(data)} ${hora}:${minuto}`;
}
