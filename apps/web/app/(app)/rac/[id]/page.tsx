import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { Papel, StatusRac, acoesDisponiveisRac } from '@rnc/core';

import { BadgeStatusRac } from '@/components/rac/badge-status-rac';
import { Button } from '@/components/ui/button';
import { obterRac } from '@/lib/consulta-rac';
import { encerramentoDoRac } from '@/lib/detalhe-rac';
import { lerSessao } from '@/lib/sessao';

import { PainelAcoesRac } from './acoes-rac';
import { SecoesRac } from './secoes-rac';

/**
 * Detalhe do RAC (§7.5 do módulo) — espelha o detalhe do RNC.
 *
 * `obterRac` aplica a visibilidade de §9 no `where`; `null` vira `notFound()`.
 * As ações do momento saem de `acoesDisponiveisRac` — o mesmo predicado que a
 * action autoriza —, com o contexto montado a partir do RAC e da sessão, incluindo
 * o **eixo das ações** (`ehResponsavelAcao`) que a E12 introduziu.
 *
 * Desde a E12: a **faixa de desfecho** (com o nº da Nova Ação quando ineficaz),
 * o link "Abrir Nova Ação" (RGQ, ineficaz, ainda não encadeado) e "Exportar PDF"
 * (todo perfil que enxerga, qualquer estado — §7.5).
 */
export default async function DetalheRacPage({ params }: { params: Promise<{ id: string }> }) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const { id } = await params;
  const rac = await obterRac(sessao, id);
  if (!rac) notFound();

  const ehResponsavelAcao = rac.acoes.some(
    (acao) => acao.responsavelId === sessao.id && !acao.concluida,
  );

  const acoes = acoesDisponiveisRac({
    papel: sessao.papel,
    status: rac.status,
    ehResponsavelProcesso: rac.responsavelProcessoId === sessao.id,
    ehResponsavelAcao,
  });

  const desfecho = encerramentoDoRac(rac);

  // "Abrir Nova Ação": só o RGQ, só no encerramento ineficaz, e só enquanto a
  // cadeia não foi estendida (um RAC filho por rodada — §4).
  const podeAbrirNovaAcao =
    sessao.papel === Papel.RGQ &&
    rac.status === StatusRac.ENCERRADO_INEFICAZ &&
    rac.novasAcoes.length === 0;

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">{rac.numero}</h1>
            <BadgeStatusRac status={rac.status} />
          </div>
          <p className="text-muted-foreground text-sm">Registro de Ação Corretiva — FOR 005.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {/* `<a>` puro, não `next/link`: a rota é binária (PDF). `Link` faria
              prefetch e tentaria ler o PDF como payload RSC. */}
          <Button asChild variant="outline" size="sm">
            <a href={`/rac/${rac.id}/pdf`}>Exportar PDF</a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/rac">Voltar à lista</Link>
          </Button>
        </div>
      </div>

      {/* Faixa de desfecho (§7.3): desenha só quando o RAC está encerrado. */}
      {desfecho !== null && (
        <div className="rounded-md border p-4">
          <p className="font-medium">{desfecho.titulo}</p>
          {desfecho.destaque !== null && (
            <div className="mt-2">
              <p className="text-muted-foreground text-xs">{desfecho.destaque.rotulo}</p>
              <p className="text-lg font-semibold">{desfecho.destaque.valor}</p>
            </div>
          )}
          {rac.novasAcoes.length > 0 && (
            <p className="mt-2 text-sm">
              Nova Ação:{' '}
              {rac.novasAcoes.map((filho) => (
                <Link key={filho.id} href={`/rac/${filho.id}`} className="hover:underline">
                  {filho.numero}
                </Link>
              ))}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <PainelAcoesRac racId={rac.id} acoes={acoes} />
        {podeAbrirNovaAcao && (
          <Button asChild variant="secondary">
            <Link href={`/rac/abertura?novaAcaoDe=${rac.id}`}>Abrir Nova Ação</Link>
          </Button>
        )}
      </div>

      <SecoesRac rac={rac} sessaoId={sessao.id} />
    </div>
  );
}
