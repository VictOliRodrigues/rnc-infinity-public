import { StatusRnc } from '@rnc/core';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { rotuloStatus } from '@/lib/status-rnc';
import { TIPOS_SELECIONAVEIS, rotuloTipo } from '@/lib/tipos-rnc';
import type { FiltroLista } from '@/lib/filtros-rnc';

/**
 * Barra de filtros da lista (escopo §5.2): status, período, setor, tipo e busca
 * por número.
 *
 * **É um `<form method="get">`, e não um Client Component.** Submeter recarrega
 * a página com a query nova, que é exatamente o que o Server Component da lista
 * espera — sem `'use client'`, sem estado, sem JavaScript. Vale a pena porque a
 * lista é a tela inicial do sistema e o chão de fábrica a abre em celular e em
 * máquina antiga; a busca continua funcionando com o script bloqueado ou ainda
 * carregando.
 *
 * Cada campo é reidratado a partir do filtro já normalizado (`defaultValue`), e
 * não da query crua: valor inválido foi descartado por `lerFiltro`, então a
 * barra mostra o que de fato está sendo aplicado. É o que evita a tela dizer
 * "status: INVENTADO" enquanto lista tudo.
 *
 * A paginação **não** entra aqui: filtrar de novo tem que voltar para a
 * primeira página, senão a pessoa filtra e cai numa página 7 que não existe mais
 * e vê uma lista vazia.
 */

/** Os `<select>` e `<input>` são nativos: não há `checkbox`/`combobox` a mais para trazer. */
const CLASSES_SELECT =
  'border-input bg-background ring-offset-background focus-visible:ring-ring h-9 w-full rounded-md border px-3 py-1 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

export function FiltrosRnc({
  filtro,
  setores,
}: {
  filtro: FiltroLista;
  setores: readonly { id: string; nome: string }[];
}) {
  return (
    <form
      method="get"
      action="/rnc"
      className="bg-card grid gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <div className="space-y-1">
        <Label htmlFor="filtro-numero">Número</Label>
        <Input
          id="filtro-numero"
          name="numero"
          defaultValue={filtro.numero ?? ''}
          placeholder="0007 ou 0007/2026"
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
          {Object.values(StatusRnc).map((status) => (
            <option key={status} value={status}>
              {rotuloStatus(status)}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <Label htmlFor="filtro-tipo">Tipo</Label>
        <select
          id="filtro-tipo"
          name="tipo"
          defaultValue={filtro.tipo ?? ''}
          className={CLASSES_SELECT}
        >
          <option value="">Todos</option>
          {TIPOS_SELECIONAVEIS.map((tipo) => (
            <option key={tipo} value={tipo}>
              {rotuloTipo(tipo)}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <Label htmlFor="filtro-setor">Setor</Label>
        <select
          id="filtro-setor"
          name="setor"
          defaultValue={filtro.setorId ?? ''}
          className={CLASSES_SELECT}
        >
          <option value="">Todos</option>
          {/*
            Setor inativo continua na lista: ele some das seleções de CADASTRO
            (E3), mas o histórico precisa dele — uma RNC antiga de um setor
            extinto ficaria impossível de filtrar.
          */}
          {setores.map((setor) => (
            <option key={setor.id} value={setor.id}>
              {setor.nome}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <Label htmlFor="filtro-de">Aberta de</Label>
        <Input id="filtro-de" name="de" type="date" defaultValue={filtro.de ?? ''} />
      </div>

      <div className="space-y-1">
        <Label htmlFor="filtro-ate">Aberta até</Label>
        <Input id="filtro-ate" name="ate" type="date" defaultValue={filtro.ate ?? ''} />
      </div>

      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
        <Button type="submit" size="sm">
          Filtrar
        </Button>
        {/*
          "Limpar" é um link para a rota sem query, e não um `type="reset"`:
          reset devolveria os campos aos valores atuais do formulário (os do
          filtro aplicado), não a lista ao estado sem filtro.
        */}
        <Button asChild variant="ghost" size="sm">
          <a href="/rnc">Limpar</a>
        </Button>
      </div>
    </form>
  );
}
