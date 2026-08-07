import Link from 'next/link';
import { redirect } from 'next/navigation';

import { StatusRnc, ehRgq } from '@rnc/core';
import { prisma } from '@rnc/db';

import { BadgeStatus } from '@/components/rnc/badge-status';
import { ParadoHa } from '@/components/rnc/parado-ha';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { listarRnc } from '@/lib/consulta-rnc';
import { lerFiltro, type QueryLista } from '@/lib/filtros-rnc';
import { formatarData } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';
import { rotulosDosTipos } from '@/lib/tipos-rnc';

import { FiltrosRnc } from './filtros';

/**
 * Lista de RNC — a tela inicial do sistema (escopo §5.2) — E5 · T5.2.
 *
 * Server Component. A visibilidade é aplicada no `where` por `listarRnc`
 * (`lib/consulta-rnc.ts`), **nunca** filtrando em memória: o que a pessoa não
 * pode ver não chega nem a sair do banco, e o total da paginação também não o
 * conta.
 *
 * Ordem padrão do mais antigo para o mais novo. Não é preferência de leitura: a
 * v1 não tem prazo formal (§12), então o que dá noção de urgência é a coluna
 * **"Parado há"** — derivada dos carimbos, não campo — e a ordem que põe no topo
 * o que espera há mais tempo.
 *
 * O RGQ ganha os dois atalhos de fila de §5.2 ("aguardando tratativa" e
 * "aguardando verificação de eficácia"), que são links para a própria lista com
 * `?status=…` — a fila é um recorte da lista, não outra tela.
 */

/** Um atalho de fila do RGQ: rótulo + o status que ele filtra. */
const FILAS_RGQ: readonly { rotulo: string; status: StatusRnc }[] = [
  { rotulo: 'Aguardando tratativa', status: StatusRnc.ABERTA },
  { rotulo: 'Aguardando verificação', status: StatusRnc.AGUARDANDO_VERIFICACAO },
];

/** Preserva os filtros ao trocar de página — senão paginar zeraria a busca. */
function urlDaPagina(query: QueryLista, pagina: number): string {
  const parametros = new URLSearchParams();

  for (const [chave, valor] of Object.entries(query)) {
    if (chave === 'pagina') continue;
    const primeiro = Array.isArray(valor) ? valor[0] : valor;
    if (typeof primeiro === 'string' && primeiro !== '') parametros.set(chave, primeiro);
  }

  parametros.set('pagina', String(pagina));
  return `/rnc?${parametros.toString()}`;
}

export default async function ListaRncPage({
  searchParams,
}: {
  searchParams: Promise<QueryLista>;
}) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const query = await searchParams;
  const filtro = lerFiltro(query);

  // Um único instante para a página inteira: medir cada linha contra uma leitura
  // nova do relógio faria duas RNC abertas no mesmo segundo exibirem números
  // diferentes.
  const agora = new Date();

  const [{ itens, total, pagina, totalPaginas }, setores] = await Promise.all([
    listarRnc(sessao, filtro),
    prisma.setor.findMany({
      select: { id: true, nome: true },
      orderBy: { nome: 'asc' },
    }),
  ]);

  const administrador = ehRgq(sessao.papel);

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Registros de Não Conformidade</h1>
          <p className="text-muted-foreground text-sm">
            {total === 0
              ? 'Nenhum registro encontrado.'
              : `${total} ${total === 1 ? 'registro' : 'registros'} · página ${pagina} de ${totalPaginas}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {administrador &&
            FILAS_RGQ.map((fila) => (
              <Button key={fila.status} asChild variant="outline" size="sm">
                <Link href={`/rnc?status=${fila.status}`}>{fila.rotulo}</Link>
              </Button>
            ))}
          <Button asChild size="sm">
            <Link href="/rnc/abertura">Abrir RNC</Link>
          </Button>
        </div>
      </div>

      <FiltrosRnc filtro={filtro} setores={setores} />

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Abertura</TableHead>
              <TableHead>Emitente</TableHead>
              <TableHead>Setor</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Parado há</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {itens.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-muted-foreground py-8 text-center">
                  {/*
                    Mensagem própria para o vazio: "nenhuma RNC" e "nenhuma RNC
                    com esses filtros" são situações diferentes, e confundi-las
                    faz a pessoa achar que o sistema perdeu registros.
                  */}
                  Nenhuma RNC encontrada com os filtros aplicados.
                </TableCell>
              </TableRow>
            ) : (
              itens.map((rnc) => (
                <TableRow key={rnc.id}>
                  <TableCell className="font-medium">
                    <Link href={`/rnc/${rnc.id}`} className="hover:underline">
                      {rnc.numero}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatarData(rnc.dataAbertura)}
                  </TableCell>
                  <TableCell>{rnc.emitente.nome}</TableCell>
                  <TableCell>{rnc.emitenteSetor.nome}</TableCell>
                  <TableCell className="text-sm">
                    {rotulosDosTipos(rnc.tipos).join(', ') || '—'}
                  </TableCell>
                  <TableCell>{rnc.responsavel?.nome ?? '—'}</TableCell>
                  <TableCell>
                    <BadgeStatus status={rnc.status} />
                  </TableCell>
                  <TableCell>
                    <ParadoHa
                      marcos={{
                        status: rnc.status,
                        dataAbertura: rnc.dataAbertura,
                        designadoEm: rnc.designadoEm,
                        assinadoResponsavelEm: rnc.assinadoResponsavelEm,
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
