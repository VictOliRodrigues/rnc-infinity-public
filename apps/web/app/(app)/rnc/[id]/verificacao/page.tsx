import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { AcaoRnc, podeExecutar } from '@rnc/core';

import { BadgeStatus } from '@/components/rnc/badge-status';
import { Button } from '@/components/ui/button';
import { obterRnc } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { SecaoEmitente, SecaoTratativa } from '../secoes';
import { FormVerificacao } from './form-verificacao';

/**
 * Tela de verificação da eficácia (escopo §5.7) — E7 · T7.1 e T7.2.
 *
 * Server Component, com a mesma política da tela de tratativa: `obterRnc` aplica
 * a visibilidade **no `where`** e `null` vira `notFound()`.
 *
 * **Quem enxerga mas não verifica também recebe `notFound()`.** §5.7 é literal:
 * a seção 3 é **exclusiva do RGQ** e só existe em `AGUARDANDO_VERIFICACAO`. O
 * botão não aparece para os demais perfis, mas a URL é adivinhável, e ver não é
 * verificar. Responder `/acesso-negado` aqui confirmaria que a RNC existe e está
 * aguardando verificação — informação sobre documento alheio. A action revalida a
 * mesma regra: esconder a tela nunca é a guarda.
 *
 * `podeExecutar(VERIFICAR, …)` é a mesma matriz §6 que a action consulta por
 * `transicao()`. Aqui basta o predicado: a página não grava nada, então não
 * precisa do destino — e ainda não sabe qual seria, porque depende da resposta
 * de "solução adequada" que o RGQ ainda vai dar.
 *
 * O topo repete **as duas seções anteriores** em leitura (§5.7), reaproveitando
 * `SecaoEmitente` (E6) e `SecaoTratativa` (extraída em E7) do detalhe — nenhuma
 * das duas é reescrita aqui.
 */
export default async function VerificacaoPage({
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

  const podeVerificar = podeExecutar(AcaoRnc.VERIFICAR, {
    papel: sessao.papel,
    status: rnc.status,
    ehResponsavel: rnc.responsavelId !== null && rnc.responsavelId === sessao.id,
  });

  // Enxerga o documento, mas não é quem o verifica — ver nota do módulo.
  if (!podeVerificar) notFound();

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold">
              Verificação da eficácia — RNC {rnc.numero}
            </h1>
            <BadgeStatus status={rnc.status} />
          </div>
          <p className="text-muted-foreground text-sm">
            Registre a reinspeção e assine. O envio encerra a RNC em definitivo —
            não há reabertura.
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link href={`/rnc/${rnc.id}`}>Voltar para o RNC</Link>
        </Button>
      </div>

      {/* §5.7 — as duas seções anteriores em leitura, com os carimbos. */}
      <SecaoEmitente rnc={rnc} />
      <SecaoTratativa rnc={rnc} />

      <FormVerificacao
        rncId={rnc.id}
        // §5.7: o RGQ é o usuário logado, somente leitura na tela. Quem grava o
        // `rgqId` é a action, a partir da sessão — este nome é só exibição.
        rgq={sessao.nome}
        // O "hoje" de referência sai do fuso fixo do Brasil, no SERVIDOR: é o
        // mesmo valor que a action usa para revalidar a data da reinspeção.
        hojeIso={dataIsoEmSaoPaulo(new Date())}
      />
    </div>
  );
}
