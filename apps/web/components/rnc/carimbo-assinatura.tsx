import { textoAssinatura } from '@rnc/core';

import { cn } from '@/lib/utils';
import { formatarDataHora } from '@/lib/format';

/**
 * Exibição padronizada da assinatura eletrônica (T2.5).
 *
 * → `Assinado eletronicamente por João da Silva (jsilva) — 20/07/2026 14:32`
 *
 * Duas fontes únicas se encontram aqui e em nenhum outro lugar: o **enunciado**
 * vem de `textoAssinatura` (`@rnc/core`, escopo §4) e o **formato da data** vem
 * de `formatarDataHora` (`lib/format`, fuso `America/Sao_Paulo`). Nenhuma tela
 * deve montar esse texto na mão — é ele que aparece no lugar da linha de
 * assinatura do FOR 004, inclusive no PDF (E9).
 *
 * Server-friendly: sem estado, efeito ou handler, então nada de `'use client'`.
 * Recebe `assinadoEm` como `Date` — quem renderiza de um Client Component deve
 * formatar antes de cruzar a fronteira.
 */
export function CarimboAssinatura({
  nome,
  username,
  assinadoEm,
  className,
}: {
  nome: string;
  username: string;
  assinadoEm: Date;
  className?: string;
}) {
  return (
    <p className={cn('text-muted-foreground text-sm', className)}>
      {textoAssinatura({
        nome,
        username,
        dataHoraFormatada: formatarDataHora(assinadoEm),
      })}
    </p>
  );
}
