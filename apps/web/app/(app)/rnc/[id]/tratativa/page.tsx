import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { AcaoRnc, podeExecutar } from '@rnc/core';

import { BadgeStatus } from '@/components/rnc/badge-status';
import { Button } from '@/components/ui/button';
import { obterRnc } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { SecaoEmitente } from '../secoes';
import { FormTratativa } from './form-tratativa';

/**
 * Tela de tratativa (escopo §5.6) — E6 · T6.3 e T6.4.
 *
 * Server Component, com a mesma política do detalhe: `obterRnc` aplica a
 * visibilidade **no `where`** e `null` vira `notFound()`.
 *
 * **Quem enxerga mas não pode preencher também recebe `notFound()`.** É a guarda
 * de servidor de T6.4 na camada de navegação: o botão "Preencher tratativa" não
 * aparece para quem não é o designado, mas a URL é adivinhável, e ver não é
 * preencher. Responder `/acesso-negado` aqui confirmaria que a RNC existe e está
 * em tratativa — informação sobre documento alheio. A action revalida a mesma
 * regra: esconder a tela nunca é a guarda.
 *
 * `podeExecutar(TRATAR, …)` autoriza pela **pessoa** designada, não pelo papel —
 * o RGQ que não é o responsável não trata, e o líder designado trata por ser a
 * pessoa, não por ser líder.
 *
 * O topo repete a seção 1 em leitura (§5.6: "tudo o que o emitente preencheu,
 * incluindo o carimbo de assinatura") reaproveitando `SecaoEmitente` do detalhe.
 */
export default async function TratativaPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const { id } = await params;
  const rnc = await obterRnc(sessao, id);

  // Não existe OU não é visível — a mesma resposta para os dois casos.
  if (!rnc) notFound();

  const podeTratar = podeExecutar(AcaoRnc.TRATAR, {
    papel: sessao.papel,
    status: rnc.status,
    ehResponsavel: rnc.responsavelId !== null && rnc.responsavelId === sessao.id,
  });

  // Enxerga o documento, mas não é quem o preenche — ver nota do módulo.
  if (!podeTratar) notFound();

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold">Tratativa — RNC {rnc.numero}</h1>
            <BadgeStatus status={rnc.status} />
          </div>
          <p className="text-muted-foreground text-sm">
            Preencha a disposição, assine e envie para a verificação de eficácia.
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link href={`/rnc/${rnc.id}`}>Voltar para o RNC</Link>
        </Button>
      </div>

      {/* §5.6 — o bloco do emitente em leitura, com o carimbo dele. */}
      <SecaoEmitente rnc={rnc} />

      <FormTratativa
        rncId={rnc.id}
        responsavel={rnc.responsavel?.nome ?? '—'}
        setor={rnc.responsavelSetor?.nome ?? '—'}
        // O "hoje" de referência sai do fuso fixo do Brasil, no SERVIDOR: é o
        // mesmo valor que a action usa para revalidar a data da resolução.
        hojeIso={dataIsoEmSaoPaulo(new Date())}
      />
    </div>
  );
}
