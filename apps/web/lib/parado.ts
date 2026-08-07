/**
 * Apresentação da coluna "Parado há" (escopo §5.2) — E5 · T5.2.
 *
 * Divisão de responsabilidade com o domínio: o core diz **há quanto tempo** a
 * RNC está parada (`instanteParada` + `diasParados`, em `@rnc/core/estado/parado`);
 * esta camada diz **como isso aparece** — o rótulo textual e a faixa de urgência.
 * O core não conhece fuso nem Tailwind, e o que é "muito tempo" não é regra de
 * negócio: é decisão de produto.
 *
 * Funções puras (número → string): sem React, sem DOM, testáveis no env `node`.
 *
 * **`null` significa "não está parada"** — o ciclo encerrou (ver a tabela de
 * `instanteParada`) — e não "sem informação". A coluna mostra um traço, nunca
 * uma contagem herdada de uma conversão descuidada de `null`.
 */

/**
 * Os limites das faixas de urgência, em dias parados.
 *
 * **Decisão de produto, não regra do escopo.** §12 é explícito em não haver SLA
 * na v1: o sistema não sabe o que é "atrasado". §5.2 só exige que "3 dias e 3
 * meses não pareçam a mesma coisa" na tela. Os limites moram aqui, nomeados e
 * exportados, para virarem parâmetro no dia em que houver prazo formal — sem
 * caça a número mágico espalhado por componente.
 *
 * Leitura: até 7 dias neutro · de 8 a 30 atenção · 31 ou mais crítico.
 */
export const FAIXAS_PARADO = {
  atencao: 8,
  critico: 31,
} as const;

/** A partir de quantos dias o rótulo troca de unidade (dias → meses). */
const DIAS_POR_MES = 30;

/** O que a coluna mostra quando a RNC não está parada. */
const SEM_TEMPO = '—';

/**
 * Rótulo textual do tempo parado.
 *
 * A unidade muda a partir de 30 dias porque a coluna existe para dar noção de
 * urgência numa varredura visual: "94 dias" e "5 dias" são dois números em
 * coluna estreita, mas "3 meses" e "5 dias" se distinguem de relance. O texto
 * acompanha **sempre** a cor — a cor nunca é o único sinal (daltonismo, impressão
 * em preto e branco, tela de chão de fábrica).
 */
export function rotuloParadoHa(dias: number | null): string {
  if (dias === null) return SEM_TEMPO;
  if (dias <= 0) return 'hoje';
  if (dias === 1) return '1 dia';
  if (dias < DIAS_POR_MES) return `${dias} dias`;

  const meses = Math.floor(dias / DIAS_POR_MES);
  return meses === 1 ? '1 mês' : `${meses} meses`;
}

/** Classes Tailwind por faixa — legíveis em claro e escuro, como `lib/status-rnc.ts`. */
const ESTILO_NEUTRO = 'text-muted-foreground';
const ESTILO_ATENCAO = 'text-amber-700 dark:text-amber-400';
const ESTILO_CRITICO = 'font-medium text-red-700 dark:text-red-400';

/**
 * Classes de cor da faixa de urgência.
 *
 * RNC encerrada (`null`) cai no neutro: ela não está parada e não pode herdar
 * cor de urgência nenhuma — uma lista de RNC antigas encerradas ficaria vermelha
 * inteira e a cor deixaria de significar coisa alguma.
 */
export function estiloParadoHa(dias: number | null): string {
  if (dias === null) return ESTILO_NEUTRO;
  if (dias >= FAIXAS_PARADO.critico) return ESTILO_CRITICO;
  if (dias >= FAIXAS_PARADO.atencao) return ESTILO_ATENCAO;
  return ESTILO_NEUTRO;
}
