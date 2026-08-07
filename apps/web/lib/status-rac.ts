import { StatusRac } from '@rnc/core';

/**
 * Mapeamento de `StatusRac` para a UI (rótulo pt-BR + cor semântica) — espelha
 * `lib/status-rnc.ts`. Definido UMA vez e reutilizado pelo badge de status do RAC.
 * Funções puras, com fallback neutro — status inesperado não quebra a tela.
 */

const ROTULOS: Record<StatusRac, string> = {
  [StatusRac.ABERTO]: 'Aberto',
  [StatusRac.EM_TRATAMENTO]: 'Em tratamento',
  [StatusRac.AGUARDANDO_VERIFICACAO]: 'Aguardando verificação',
  [StatusRac.ENCERRADO_EFICAZ]: 'Encerrado (eficaz)',
  [StatusRac.ENCERRADO_INEFICAZ]: 'Encerrado (ineficaz)',
  [StatusRac.CANCELADO]: 'Cancelado',
};

const ROTULO_PADRAO = 'Desconhecido';

const ESTILOS: Record<StatusRac, string> = {
  [StatusRac.ABERTO]:
    'border-transparent bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  [StatusRac.EM_TRATAMENTO]:
    'border-transparent bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  [StatusRac.AGUARDANDO_VERIFICACAO]:
    'border-transparent bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300',
  [StatusRac.ENCERRADO_EFICAZ]:
    'border-transparent bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  [StatusRac.ENCERRADO_INEFICAZ]:
    'border-transparent bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  [StatusRac.CANCELADO]:
    'border-transparent bg-zinc-100 text-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300',
};

const ESTILO_PADRAO = 'border-transparent bg-muted text-muted-foreground';

/** Rótulo pt-BR do status do RAC; fallback neutro para valor desconhecido. */
export function rotuloStatusRac(status: StatusRac): string {
  return ROTULOS[status] ?? ROTULO_PADRAO;
}

/** Classes de cor semântica do status do RAC; fallback neutro. */
export function estiloStatusRac(status: StatusRac): string {
  return ESTILOS[status] ?? ESTILO_PADRAO;
}
