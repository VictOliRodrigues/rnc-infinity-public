import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { rotuloStatus, estiloStatus } from '@/lib/status-rnc';
import type { StatusRnc } from '@rnc/core';

/**
 * Badge de domínio para o status de uma RNC.
 *
 * Envolve o `Badge` (shadcn/ui) aplicando rótulo pt-BR e cor semântica de
 * `lib/status-rnc` — a cor é definida uma vez lá e apenas reutilizada aqui.
 *
 * Server-friendly: sem estado/efeito/handler e recebe só props serializáveis
 * (`status` é uma string de enum), então não precisa de `'use client'`.
 */
export function BadgeStatus({
  status,
  className,
}: {
  status: StatusRnc;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(estiloStatus(status), className)}>
      {rotuloStatus(status)}
    </Badge>
  );
}
