import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { AcaoRnc, camposCorrigiveis, podeExecutar } from '@rnc/core';

import { BadgeStatus } from '@/components/rnc/badge-status';
import { Button } from '@/components/ui/button';
import { obterRnc } from '@/lib/consulta-rnc';
import { dataIsoEmSaoPaulo } from '@/lib/format';
import { lerSessao } from '@/lib/sessao';

import { FormCorrecao } from './form-correcao';

/**
 * Tela de correção pós-assinatura (escopo §3 e §6) — E8 · T8.3.
 *
 * Server Component, com a mesma política das telas de tratativa e verificação:
 * `obterRnc` aplica a visibilidade **no `where`** e `null` vira `notFound()`.
 *
 * **Quem enxerga mas não corrige também recebe `notFound()`.** §6 dá a correção
 * só ao RGQ. O botão não aparece para os demais perfis, mas a URL é adivinhável,
 * e ver não é corrigir. Responder `/acesso-negado` aqui confirmaria que a RNC
 * existe — informação sobre documento alheio. A action revalida a mesma regra:
 * esconder a tela nunca é a guarda.
 *
 * **Não há guarda de estado**, e isso é §6 literal: o estado exigido para editar
 * após assinatura é *qualquer*, encerrados inclusive. É a única tela de ação do
 * sistema que abre para uma RNC fechada — e é para isso que ela existe.
 *
 * `camposCorrigiveis` decide o que o formulário mostra, pelo **critério da
 * assinatura**: seção não assinada não aparece, porque não há o que corrigir
 * onde ninguém assinou (isso é o fluxo normal). A action revalida a mesma lista.
 *
 * As datas atravessam a fronteira como **string ISO**, não como `Date`: é o que
 * o `<input type="date">` consome e o que o schema compartilhado valida.
 */
export default async function CorrecaoPage({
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

  const podeCorrigir = podeExecutar(AcaoRnc.CORRIGIR, {
    papel: sessao.papel,
    status: rnc.status,
    ehResponsavel: rnc.responsavelId !== null && rnc.responsavelId === sessao.id,
  });

  // Enxerga o documento, mas não é quem o corrige — ver nota do módulo.
  if (!podeCorrigir) notFound();

  const corrigiveis = camposCorrigiveis(rnc);

  // Nenhuma seção assinada é caso teórico (a abertura só grava depois de
  // assinar), mas um formulário sem campo nenhum não é tela: é um beco.
  if (corrigiveis.length === 0) notFound();

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold">
              Correção pós-assinatura — RNC {rnc.numero}
            </h1>
            <BadgeStatus status={rnc.status} />
          </div>
          <p className="text-muted-foreground text-sm">
            Corrija o conteúdo das seções já assinadas. A justificativa é
            obrigatória e a correção fica registrada no histórico, com o valor
            anterior e o novo.
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link href={`/rnc/${rnc.id}`}>Voltar para o RNC</Link>
        </Button>
      </div>

      <FormCorrecao
        rncId={rnc.id}
        hojeIso={dataIsoEmSaoPaulo(new Date())}
        corrigiveis={corrigiveis}
        valores={{
          dataOcorrido: dataIsoEmSaoPaulo(rnc.dataOcorrido),
          tipos: rnc.tipos,
          terceiroEnvolvido: rnc.terceiroEnvolvido ?? '',
          descricao: rnc.descricao,
          disposicoes: rnc.disposicoes,
          disposicaoOutro: rnc.disposicaoOutro ?? '',
          descricaoDisposicao: rnc.descricaoDisposicao ?? '',
          dataResolucao:
            rnc.dataResolucao === null ? '' : dataIsoEmSaoPaulo(rnc.dataResolucao),
          dataReinspecao:
            rnc.dataReinspecao === null ? '' : dataIsoEmSaoPaulo(rnc.dataReinspecao),
          observacoes: rnc.observacoes ?? '',
        }}
      />
    </div>
  );
}
