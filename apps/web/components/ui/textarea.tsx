import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Primitivo shadcn de texto longo.
 *
 * Vendorizado em E4 para a "descrição detalhada" do FOR 004 (§5.4) e reusado
 * pela tratativa (E6) e pelas observações da verificação (E7). Não traz
 * dependência nova: o primitivo do shadcn é um `<textarea>` estilizado, sem
 * Radix por baixo — ao contrário do `checkbox`, que por isso não foi vendorizado.
 */
function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'border-input placeholder:text-muted-foreground dark:bg-input/30 flex field-sizing-content min-h-24 w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
        'aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
