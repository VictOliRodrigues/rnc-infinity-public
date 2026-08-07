import type { StatusRac } from '@rnc/core';

import { Badge } from '@/components/ui/badge';
import { estiloStatusRac, rotuloStatusRac } from '@/lib/status-rac';
import { cn } from '@/lib/utils';

/**
 * Badge de domínio para o status de um RAC — espelha `BadgeStatus` do RNC.
 * Server-friendly (sem estado/efeito/handler): recebe só a string de enum.
 */
export function BadgeStatusRac({
  status,
  className,
}: {
  status: StatusRac;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(estiloStatusRac(status), className)}>
      {rotuloStatusRac(status)}
    </Badge>
  );
}
