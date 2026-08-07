import { diasParados, instanteParadaRac, type MarcosRac } from '@rnc/core';

import { estiloParadoHa, rotuloParadoHa } from '@/lib/parado';
import { cn } from '@/lib/utils';

/**
 * Coluna "Parado há" do RAC (§7.5) — espelha `ParadoHa` do RNC.
 *
 * Reúne o core (`instanteParadaRac` escolhe o carimbo por status; `diasParados`
 * conta os períodos de 24h — a MESMA contagem do RNC) e a web (`lib/parado`
 * traduz o número em rótulo e faixa de cor). O `agora` é **injetado** por quem
 * renderiza, para todas as linhas serem medidas contra o mesmo instante.
 */
export function ParadoHaRac({
  marcos,
  agora,
  className,
}: {
  marcos: MarcosRac;
  agora: Date;
  className?: string;
}) {
  const desde = instanteParadaRac(marcos);
  const dias = desde === null ? null : diasParados(desde, agora);

  return (
    <span
      className={cn('text-sm whitespace-nowrap', estiloParadoHa(dias), className)}
      title={dias === null ? 'RAC encerrado — não está parado' : undefined}
    >
      {rotuloParadoHa(dias)}
    </span>
  );
}
