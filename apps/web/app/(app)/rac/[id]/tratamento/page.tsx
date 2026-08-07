import { notFound, redirect } from 'next/navigation';

import { StatusRac } from '@rnc/core';

import { listarCandidatosRac } from '@/lib/candidatos-rac';
import { obterRac } from '@/lib/consulta-rac';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { FormAcaoImediata } from './form-acao-imediata';

/**
 * Etapa 1 do tratamento (§7.2) — ação imediata + análise.
 *
 * `notFound()` para quem enxerga o RAC mas não pode tratá-lo (não é o responsável
 * pelo processo, ou o RAC não está `ABERTO`): chegar por URL não vira formulário
 * — mesma política das telas de tratativa/verificação do RNC.
 */
export default async function TratamentoRacPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const { id } = await params;
  const rac = await obterRac(sessao, id);
  if (!rac) notFound();

  const podeTratar =
    rac.status === StatusRac.ABERTO && rac.responsavelProcessoId === sessao.id;
  if (!podeTratar) notFound();

  const { candidatos } = await listarCandidatosRac();

  return (
    <div className="space-y-4 py-4">
      <div>
        <h1 className="text-xl font-semibold">Tratar {rac.numero}</h1>
        <p className="text-muted-foreground text-sm">
          Etapa 1 de 2 — ação imediata e análise da eficácia.
        </p>
      </div>

      <FormAcaoImediata
        racId={rac.id}
        candidatos={candidatos}
        hojeIso={dataIsoEmSaoPaulo(new Date())}
      />
    </div>
  );
}
