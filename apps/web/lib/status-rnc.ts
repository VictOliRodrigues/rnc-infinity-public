import { StatusRnc } from '@rnc/core';

/**
 * Mapeamento de `StatusRnc` para a UI (rótulo pt-BR + cor semântica).
 *
 * Definido UMA vez aqui e reutilizado pelo `BadgeStatus` (rnc-web.md:
 * "BadgeStatus: cor semântica por StatusRnc, definida uma vez e reutilizada").
 * Funções puras — sem React, sem DOM — para serem testáveis em env `node`.
 *
 * Ambos os mapas têm fallback neutro: um status inesperado vindo do banco não
 * pode quebrar a renderização, então nunca lançamos no default.
 */

const ROTULOS: Record<StatusRnc, string> = {
  [StatusRnc.ABERTA]: 'Aberta',
  [StatusRnc.EM_TRATATIVA]: 'Em tratativa',
  [StatusRnc.AGUARDANDO_VERIFICACAO]: 'Aguardando verificação',
  [StatusRnc.ENCERRADA_EFICAZ]: 'Encerrada (eficaz)',
  [StatusRnc.ENCERRADA_INEFICAZ]: 'Encerrada (ineficaz)',
  [StatusRnc.CANCELADA]: 'Cancelada',
};

const ROTULO_PADRAO = 'Desconhecido';

/**
 * Classes Tailwind de cor semântica por status (legíveis em claro e escuro).
 * Cada status tem cor própria; abertos e encerrados nunca compartilham estilo.
 */
const ESTILOS: Record<StatusRnc, string> = {
  [StatusRnc.ABERTA]:
    'border-transparent bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  [StatusRnc.EM_TRATATIVA]:
    'border-transparent bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  [StatusRnc.AGUARDANDO_VERIFICACAO]:
    'border-transparent bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300',
  [StatusRnc.ENCERRADA_EFICAZ]:
    'border-transparent bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  [StatusRnc.ENCERRADA_INEFICAZ]:
    'border-transparent bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  [StatusRnc.CANCELADA]:
    'border-transparent bg-zinc-100 text-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300',
};

const ESTILO_PADRAO = 'border-transparent bg-muted text-muted-foreground';

/** Rótulo pt-BR do status; fallback neutro para valor desconhecido. */
export function rotuloStatus(status: StatusRnc): string {
  return ROTULOS[status] ?? ROTULO_PADRAO;
}

/** Classes de cor semântica do status; fallback neutro para valor desconhecido. */
export function estiloStatus(status: StatusRnc): string {
  return ESTILOS[status] ?? ESTILO_PADRAO;
}
