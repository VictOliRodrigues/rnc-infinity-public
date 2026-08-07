import { notFound, redirect } from 'next/navigation';

import { StatusRac } from '@rnc/core';

import { listarCandidatosRac } from '@/lib/candidatos-rac';
import { obterRac } from '@/lib/consulta-rac';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { FormConclusao } from './form-conclusao';

/**
 * Etapa 2 do tratamento (§7.2) — causa raiz, ações corretivas, desdobramentos e
 * assinatura.
 *
 * `notFound()` para quem não é o responsável pelo processo ou para RAC fora de
 * `EM_TRATAMENTO`. A causa raiz e as ações corretivas são pedidas **sempre**, em
 * todo RAC — a eficácia da etapa 1 não é passada ao formulário, porque não decide
 * mais nada (§4 do módulo, correção de 05/08/2026).
 */
export default async function ConclusaoRacPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const { id } = await params;
  const rac = await obterRac(sessao, id);
  if (!rac) notFound();

  const podeConcluir =
    rac.status === StatusRac.EM_TRATAMENTO && rac.responsavelProcessoId === sessao.id;
  if (!podeConcluir) notFound();

  const { candidatos, setores } = await listarCandidatosRac();

  return (
    <div className="space-y-4 py-4">
      <div>
        <h1 className="text-xl font-semibold">Concluir tratamento — {rac.numero}</h1>
        <p className="text-muted-foreground text-sm">Etapa 2 de 2.</p>
      </div>

      <FormConclusao
        racId={rac.id}
        candidatos={candidatos}
        setores={setores}
        hojeIso={dataIsoEmSaoPaulo(new Date())}
      />
    </div>
  );
}
