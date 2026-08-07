import Link from 'next/link';
import { redirect } from 'next/navigation';

import { ehRgq } from '@rnc/core';

import { BadgeStatusRac } from '@/components/rac/badge-status-rac';
import { ParadoHaRac } from '@/components/rac/parado-ha-rac';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { listarRacs } from '@/lib/consulta-rac';
import { lerFiltroRac, type QueryListaRac } from '@/lib/filtros-rac';
import { rotuloFormaDeteccao } from '@/lib/forma-deteccao-rac';
import { formatarData } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { FiltrosRac } from './filtros-rac';

/**
 * Lista de RAC (§7.5 do módulo) — espelha a lista de RNC.
 *
 * Server Component. A visibilidade de §9 é aplicada no `where` por `listarRacs`
 * (`lib/consulta-rac.ts`), nunca em memória. Ordem do mais antigo — a coluna
 * "Parado há" e a ordem dão a noção de urgência (sem SLA na v1, §12 do RNC).
 * Só o RGQ abre RAC (§11, premissa 1), então o botão "Abrir RAC" só aparece para
 * ele — a guarda de verdade é a action.
 */

function urlDaPagina(query: QueryListaRac, pagina: number): string {
  const parametros = new URLSearchParams();
  for (const [chave, valor] of Object.entries(query)) {
    if (chave === 'pagina') continue;
    const primeiro = Array.isArray(valor) ? valor[0] : valor;
    if (typeof primeiro === 'string' && primeiro !== '') parametros.set(chave, primeiro);
  }
  parametros.set('pagina', String(pagina));
  return `/rac?${parametros.toString()}`;
}

export default async function ListaRacPage({
  searchParams,
}: {
  searchParams: Promise<QueryListaRac>;
}) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const query = await searchParams;
  const filtro = lerFiltroRac(query);
  const agora = new Date();

  const { itens, total, pagina, totalPaginas } = await listarRacs(sessao, filtro);
  const administrador = ehRgq(sessao.papel);

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Ações Corretivas (RAC)</h1>
          <p className="text-muted-foreground text-sm">
            {total === 0
              ? 'Nenhum registro encontrado.'
              : `${total} ${total === 1 ? 'registro' : 'registros'} · página ${pagina} de ${totalPaginas}`}
          </p>
        </div>

        {administrador && (
          <Button asChild size="sm">
            <Link href="/rac/abertura">Abrir RAC</Link>
          </Button>
        )}
      </div>

      <FiltrosRac filtro={filtro} />

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Abertura</TableHead>
              <TableHead>Responsável pelo processo</TableHead>
              <TableHead>Setor</TableHead>
              <TableHead>Forma de detecção</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Parado há</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {itens.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground py-8 text-center">
                  Nenhum RAC encontrado com os filtros aplicados.
                </TableCell>
              </TableRow>
            ) : (
              itens.map((rac) => (
                <TableRow key={rac.id}>
                  <TableCell className="font-medium">
                    <Link href={`/rac/${rac.id}`} className="hover:underline">
                      {rac.numero}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatarData(rac.dataAbertura)}
                  </TableCell>
                  <TableCell>{rac.responsavelProcesso.nome}</TableCell>
                  <TableCell>{rac.responsavelProcessoSetor.nome}</TableCell>
                  <TableCell className="text-sm">
                    {rotuloFormaDeteccao(rac.formaDeteccao)}
                  </TableCell>
                  <TableCell>
                    <BadgeStatusRac status={rac.status} />
                  </TableCell>
                  <TableCell>
                    <ParadoHaRac
                      marcos={{
                        status: rac.status,
                        dataAbertura: rac.dataAbertura,
                        assinadoResponsavelProcessoEm: rac.assinadoResponsavelProcessoEm,
                      }}
                      agora={agora}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {totalPaginas > 1 && (
        <nav
          aria-label="Paginação"
          className="text-muted-foreground flex items-center justify-between text-sm"
        >
          <Button asChild variant="outline" size="sm" disabled={pagina <= 1}>
            <Link
              href={urlDaPagina(query, pagina - 1)}
              aria-disabled={pagina <= 1}
              className={pagina <= 1 ? 'pointer-events-none opacity-50' : undefined}
            >
              Anterior
            </Link>
          </Button>
          <span>
            Página {pagina} de {totalPaginas}
          </span>
          <Button asChild variant="outline" size="sm" disabled={pagina >= totalPaginas}>
            <Link
              href={urlDaPagina(query, pagina + 1)}
              aria-disabled={pagina >= totalPaginas}
              className={pagina >= totalPaginas ? 'pointer-events-none opacity-50' : undefined}
            >
              Próxima
            </Link>
          </Button>
        </nav>
      )}
    </div>
  );
}
