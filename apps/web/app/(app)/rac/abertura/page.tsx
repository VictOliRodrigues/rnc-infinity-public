import { redirect } from 'next/navigation';

import { ehRgq } from '@rnc/core';

import { listarCandidatosRac } from '@/lib/candidatos-rac';
import { obterRac } from '@/lib/consulta-rac';
import { obterRnc } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { FormAberturaRac } from './form-abertura-rac';

/**
 * Abertura de RAC (§7.1 do módulo).
 *
 * **Só o RGQ** (§11, premissa 1): a página manda para `/acesso-negado` quem não é
 * RGQ (a guarda de verdade é a action). Carrega os candidatos (usuários/setores
 * ativos) para os selects. Duas portas de entrada, ambas pré-preenchidas:
 *
 * - `?rncOrigem=<id>` (§5.1/§8) — a partir de um RNC reprovado: trava a forma em
 *   "Registro de Saídas Não Conformes", pré-preenche a descrição e grava o vínculo
 *   `rncOrigemId`. O RNC é lido com a visibilidade aplicada.
 * - `?novaAcaoDe=<id>` (§7.3/§4) — **Nova Ação** encadeada de um RAC reprovado:
 *   pré-preenche a descrição e a abrangência do RAC anterior e grava `novaAcaoDeId`.
 *   O RAC pai é lido com a visibilidade do RAC (`obterRac`).
 */
export default async function AberturaRacPage({
  searchParams,
}: {
  searchParams: Promise<{ rncOrigem?: string; novaAcaoDe?: string }>;
}) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');
  if (!ehRgq(sessao.papel)) redirect('/acesso-negado');

  const [{ candidatos, setores }, { rncOrigem, novaAcaoDe }] = await Promise.all([
    listarCandidatosRac(),
    searchParams,
  ]);

  let origem: { id: string; numero: string; descricao: string } | null = null;
  if (typeof rncOrigem === 'string' && rncOrigem !== '') {
    const rnc = await obterRnc(sessao, rncOrigem);
    if (rnc) origem = { id: rnc.id, numero: rnc.numero, descricao: rnc.descricao };
  }

  let novaAcao: { id: string; numero: string; descricao: string; abrangencia: string } | null =
    null;
  if (typeof novaAcaoDe === 'string' && novaAcaoDe !== '') {
    const pai = await obterRac(sessao, novaAcaoDe);
    if (pai) {
      novaAcao = {
        id: pai.id,
        numero: pai.numero,
        descricao: pai.descricaoNc,
        abrangencia: pai.abrangencia,
      };
    }
  }

  return (
    <div className="space-y-4 py-4">
      <div>
        <h1 className="text-xl font-semibold">Abrir RAC</h1>
        <p className="text-muted-foreground text-sm">
          Registro de Ação Corretiva — FOR 005. O número e a data de abertura são gerados no envio.
        </p>
      </div>

      <FormAberturaRac
        candidatos={candidatos}
        setores={setores}
        hojeIso={dataIsoEmSaoPaulo(new Date())}
        origem={origem}
        novaAcao={novaAcao}
      />
    </div>
  );
}
