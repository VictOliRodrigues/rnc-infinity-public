import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { AcaoRac, podeExecutarRac } from '@rnc/core';

import { BadgeStatusRac } from '@/components/rac/badge-status-rac';
import { Button } from '@/components/ui/button';
import { obterRac } from '@/lib/consulta-rac';
import { lerSessao } from '@/lib/sessao';

import { SecoesRac } from '../secoes-rac';
import { FormVerificacaoRac } from './form-verificacao-rac';

/**
 * Tela de verificação da eficácia do RAC (§7.3, campo 10) — E12 · T12.2.
 *
 * Server Component, mesma política das telas de ação do RNC: `obterRac` aplica a
 * visibilidade no `where`; `null` vira `notFound()`.
 *
 * **Quem enxerga mas não verifica também recebe `notFound()`.** §7.3 é literal: a
 * verificação é exclusiva do RGQ e só existe em `AGUARDANDO_VERIFICACAO`.
 * `podeExecutarRac(VERIFICAR, …)` é a mesma matriz §9 que a action consulta — aqui
 * basta o predicado (a página não grava). Responder `/acesso-negado` confirmaria
 * que o RAC existe e aguarda verificação.
 *
 * O topo repete **todo o tratamento em leitura** (§7.3), reusando `SecoesRac` do
 * detalhe — nenhuma reescrita.
 */
export default async function VerificacaoRacPage({ params }: { params: Promise<{ id: string }> }) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const { id } = await params;
  const rac = await obterRac(sessao, id);
  if (!rac) notFound();

  const podeVerificar = podeExecutarRac(AcaoRac.VERIFICAR, {
    papel: sessao.papel,
    status: rac.status,
    ehResponsavelProcesso: rac.responsavelProcessoId === sessao.id,
    ehResponsavelAcao: false,
  });
  if (!podeVerificar) notFound();

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold">Verificação da eficácia — {rac.numero}</h1>
            <BadgeStatusRac status={rac.status} />
          </div>
          <p className="text-muted-foreground text-sm">
            Verifique a implementação e a eficácia, e assine. O envio encerra o RAC em definitivo —
            não há reabertura.
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link href={`/rac/${rac.id}`}>Voltar para o RAC</Link>
        </Button>
      </div>

      {/* §7.3 — todo o tratamento em leitura, com os carimbos. */}
      <SecoesRac rac={rac} sessaoId={sessao.id} />

      <FormVerificacaoRac racId={rac.id} rgq={sessao.nome} />
    </div>
  );
}
