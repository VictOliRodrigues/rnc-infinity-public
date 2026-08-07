/**
 * Data civil (dia inteiro) como string ISO `AAAA-MM-DD` — E4 · T4.3.
 *
 * **Por que string e não `Date`.** `<input type="date">` produz `'2026-07-21'`,
 * e `new Date('2026-07-21')` é meia-noite **UTC** — que em São Paulo é 21:00 do
 * dia **20**. Um RNC aberto sobre o ocorrido de hoje seria gravado como ontem, e
 * a regra "não futura" erraria por um dia em toda a fronteira do dia. Mantendo a
 * string:
 *
 * - a comparação `dataOcorrido <= hojeIso` é **lexicográfica = cronológica**,
 *   sem fuso nenhum envolvido;
 * - o core continua sem ler relógio **e** sem formatar data (as duas proibições
 *   do domínio);
 * - quem sabe o fuso é `apps/web/lib/format.ts`, que já o fixa em
 *   `America/Sao_Paulo` — é ele que produz o `hojeIso` de referência, no
 *   servidor e no cliente.
 *
 * `dataOcorrido` (E4), `dataResolucao` (E6) e `dataReinspecao` (E7) usam este
 * mesmo par de funções.
 *
 * **Por que meio-dia UTC na conversão.** Um valor de dia inteiro guardado em
 * coluna `DateTime` precisa de uma hora qualquer. Meio-dia é a única que
 * renderiza o mesmo dia civil em qualquer fuso do Brasil (UTC-2 a UTC-5), com
 * folga de ±11h para host mal configurado. Meia-noite local seria a escolha
 * frágil: qualquer deslocamento a joga para o dia anterior ou seguinte.
 */

/** Valor não é uma data civil válida. */
export class ErroData extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroData';
  }
}

/**
 * Formato `AAAA-MM-DD`, com zero à esquerda obrigatório.
 *
 * A rigidez é proposital: é ela que garante que a comparação de strings seja
 * cronológica. `'2026-7-21'` quebraria a ordem lexicográfica.
 */
const REGEX_DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Hora âncora (UTC) de um valor de dia inteiro. Ver nota do módulo. */
const HORA_ANCORA_UTC = 12;

/**
 * `true` quando o valor é uma data ISO `AAAA-MM-DD` **existente no calendário**.
 *
 * Conferir o calendário, e não só o formato, é o ponto: `'2026-02-31'` casa com
 * o regex, e um `new Date` o "corrigiria" silenciosamente para 2 de março —
 * gravando no RNC uma data que a pessoa não escolheu.
 */
export function ehDataIso(valor: unknown): boolean {
  if (typeof valor !== 'string') return false;

  const casamento = REGEX_DATA_ISO.exec(valor);
  if (!casamento) return false;

  const ano = Number(casamento[1]);
  const mes = Number(casamento[2]);
  const dia = Number(casamento[3]);

  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;

  // Round-trip: se o dia não existe no mês, o `Date` normaliza para outro dia
  // (31/02 vira 02/03) e os componentes deixam de bater com a entrada. É o que
  // pega 29/02 em ano comum sem precisar de tabela de bissexto.
  const data = new Date(Date.UTC(ano, mes - 1, dia, HORA_ANCORA_UTC));

  return (
    data.getUTCFullYear() === ano &&
    data.getUTCMonth() === mes - 1 &&
    data.getUTCDate() === dia
  );
}

/**
 * Converte a data ISO no instante que a representa, ancorado ao **meio-dia
 * UTC** (ver nota do módulo).
 *
 * @throws `ErroData` quando o valor não é uma data civil válida.
 */
export function dataIsoParaData(iso: string): Date {
  if (!ehDataIso(iso)) {
    throw new ErroData(`Data inválida: "${iso}". Informe no formato AAAA-MM-DD.`);
  }

  const ano = Number(iso.slice(0, 4));
  const mes = Number(iso.slice(5, 7));
  const dia = Number(iso.slice(8, 10));

  return new Date(Date.UTC(ano, mes - 1, dia, HORA_ANCORA_UTC));
}

/**
 * Ano de uma data civil.
 *
 * Lê da **string**, não de um `Date`: extrair o ano de um instante exigiria
 * decidir um fuso, e é justamente disso que este módulo existe para fugir.
 *
 * @throws `ErroData` quando o valor não é uma data civil válida.
 */
export function anoDeDataIso(iso: string): number {
  if (!ehDataIso(iso)) {
    throw new ErroData(`Data inválida: "${iso}". Informe no formato AAAA-MM-DD.`);
  }

  return Number(iso.slice(0, 4));
}
