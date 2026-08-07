import { StatusRac } from '@rnc/core';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { FiltroRac } from '@/lib/filtros-rac';
import { FORMAS_SELECIONAVEIS, rotuloFormaDeteccao } from '@/lib/forma-deteccao-rac';
import { rotuloStatusRac } from '@/lib/status-rac';

/**
 * Barra de filtros da lista de RAC (§7.5) — espelha `FiltrosRnc`.
 *
 * `<form method="get">` (não Client Component): submeter recarrega a página com a
 * query nova, sem JavaScript. Filtros por **status** e **forma de detecção**
 * (§7.5) mais a busca por número.
 */

const CLASSES_SELECT =
  'border-input bg-background ring-offset-background focus-visible:ring-ring h-9 w-full rounded-md border px-3 py-1 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

export function FiltrosRac({ filtro }: { filtro: FiltroRac }) {
  return (
    <form
      method="get"
      action="/rac"
      className="bg-card grid gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <div className="space-y-1">
        <Label htmlFor="filtro-numero">Número</Label>
        <Input
          id="filtro-numero"
          name="numero"
          defaultValue={filtro.numero ?? ''}
          placeholder="0007 ou RAC 0007/2026"
          autoComplete="off"
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="filtro-status">Status</Label>
        <select
          id="filtro-status"
          name="status"
          defaultValue={filtro.status ?? ''}
          className={CLASSES_SELECT}
        >
          <option value="">Todos</option>
          {Object.values(StatusRac).map((status) => (
            <option key={status} value={status}>
              {rotuloStatusRac(status)}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <Label htmlFor="filtro-forma">Forma de detecção</Label>
        <select
          id="filtro-forma"
          name="forma"
          defaultValue={filtro.formaDeteccao ?? ''}
          className={CLASSES_SELECT}
        >
          <option value="">Todas</option>
          {FORMAS_SELECIONAVEIS.map((forma) => (
            <option key={forma} value={forma}>
              {rotuloFormaDeteccao(forma)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
        <Button type="submit" size="sm">
          Filtrar
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a href="/rac">Limpar</a>
        </Button>
      </div>
    </form>
  );
}
