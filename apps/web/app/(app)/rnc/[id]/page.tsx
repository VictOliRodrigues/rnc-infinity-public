import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { AcaoRnc, StatusRnc, acoesDisponiveis, ehRgq } from '@rnc/core';

import { BadgeStatus } from '@/components/rnc/badge-status';
import { ParadoHa } from '@/components/rnc/parado-ha';
import { Button } from '@/components/ui/button';
import { listarHistoricoDaRnc } from '@/lib/consulta-auditoria';
import { obterRnc } from '@/lib/consulta-rnc';
import { listarCandidatosDesignacao } from '@/lib/designacao';
import { proximoPasso } from '@/lib/detalhe-rnc';
import { formatarData } from '@/lib/format';
import { camposCorrigidos } from '@/lib/historico-rnc';
import { lerSessao } from '@/lib/sessao';

import { PainelAcoes } from './acoes';
import { HistoricoRnc } from './historico';
import { RacsOriginados } from './racs-originados';
import { SecoesRnc } from './secoes';

/**
 * Detalhe do RNC (escopo §5.8) — E5 · T5.4.
 *
 * Server Component. A visibilidade é aplicada **no `where`** por `obterRnc`
 * (`lib/consulta-rnc.ts`), com o `id` como mais um ramo do `AND` — nunca
 * carregando por id e conferindo permissão depois, em memória.
 *
 * **Quem não pode ver recebe `notFound()`, e não `/acesso-negado`.** As duas
 * telas parecem equivalentes e não são: "existe, mas você não pode ver" já é
 * informação sobre documento alheio, e permitiria varrer ids para descobrir
 * quantas RNC o sistema tem e quando foram abertas.
 *
 * **E7 fechou o painel de ações.** `acoesDisponiveis` decide quais botões cada
 * perfil vê em cada estado; o que cada botão faz é do `PainelAcoes` (Client
 * Component): `TRATAR` e `VERIFICAR` navegam para as telas de ação,
 * `DESIGNAR`/`REDESIGNAR` abrem o modal de §5.5 e `CANCELAR` abre o modal de
 * justificativa (§6). Nenhum botão desabilitado sobrou.
 *
 * O desfecho de uma RNC já encerrada aparece na **faixa de encerramento**, no
 * topo de `SecoesRnc` — é lá que o nº da RAC ganha destaque (§5.7) e que a
 * justificativa do cancelamento é lida.
 *
 * Os candidatos do modal são carregados **só quando há ação de designação** — ou
 * seja, só para o RGQ e só em `ABERTA`/`EM_TRATATIVA`. Carregá-los sempre poria
 * duas consultas em toda abertura do detalhe, para todo perfil, por causa de um
 * modal que a maioria das pessoas nunca vê.
 *
 * A frase de `proximoPasso` acompanha os botões e é a **mesma para todos os
 * perfis** — quem só enxerga o documento também precisa saber onde ele parou.
 *
 * **E8 acrescentou o histórico (§5.8) e a correção pós-assinatura (§6).** Duas
 * consequências nesta página:
 *
 * - O histórico é carregado **sempre**, por `lib/consulta-auditoria.ts`, com a
 *   visibilidade no `where`. Ele paga por si: é dele que sai a marca de "campo
 *   corrigido" das seções, sem coluna nova e sem uma segunda consulta.
 * - O painel de ações passa a renderizar **também quando `proximoPasso` é
 *   `null`**. Antes, `null` (RNC encerrada) fazia o painel sumir junto com os
 *   botões — o que era verdade enquanto estado terminal não tinha ação nenhuma.
 *   Com `CORRIGIR`, sumir esconderia o botão justamente onde §6 o exige.
 *
 * **E9 ligou a exportação (§5.8).** "Exportar PDF" virou um `<a>` para
 * `/rnc/[id]/pdf` — era o último botão desabilitado do sistema. Ele mora
 * **fora** do `PainelAcoes` e **não** entra em `AcaoRnc`: §6 dá a exportação a
 * "quem enxerga o RNC", em "qualquer" estado, e a matriz de `estado/acoes.ts`
 * decide por papel e por estado, que são justamente os dois eixos que a
 * exportação não usa. Quem separa é a **visibilidade** — e ela já decidiu
 * quando esta página não respondeu `notFound()`.
 */
export default async function DetalheRncPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sessao = await lerSessao();
  if (!sessao) redirect('/login');

  const { id } = await params;
  const rnc = await obterRnc(sessao, id);

  // `null` cobre os dois casos — não existe e não é visível — e os dois viram a
  // mesma resposta.
  if (!rnc) notFound();

  const passo = proximoPasso(rnc);
  const acoes = acoesDisponiveis({
    papel: sessao.papel,
    status: rnc.status,
    // Ser o responsável é sobre a PESSOA designada, não sobre o papel: é o que
    // permite ao líder designado tratar e impede o RGQ de tratar RNC alheia.
    ehResponsavel: rnc.responsavelId !== null && rnc.responsavelId === sessao.id,
  });

  // Só quem pode designar precisa das listas do modal — ver nota do módulo.
  const precisaDesignar =
    acoes.includes(AcaoRnc.DESIGNAR) || acoes.includes(AcaoRnc.REDESIGNAR);
  const { candidatos, setores } = precisaDesignar
    ? await listarCandidatosDesignacao()
    : { candidatos: [], setores: [] };

  // A trilha é lida com a MESMA regra de visibilidade do documento (T8.2), e
  // dela sai a marca de "campo corrigido" das seções (T8.3) — sem coluna nova.
  const eventos = await listarHistoricoDaRnc(sessao, rnc.id);
  const corrigidos = camposCorrigidos(eventos);

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold">RNC {rnc.numero}</h1>
            <BadgeStatus status={rnc.status} />
            <ParadoHa
              marcos={{
                status: rnc.status,
                dataAbertura: rnc.dataAbertura,
                designadoEm: rnc.designadoEm,
                assinadoResponsavelEm: rnc.assinadoResponsavelEm,
              }}
              agora={new Date()}
            />
          </div>
          <p className="text-muted-foreground text-sm">
            Aberta em {formatarData(rnc.dataAbertura)} por {rnc.emitente.nome} ·{' '}
            {rnc.emitenteSetor.nome}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/rnc">Voltar para a lista</Link>
          </Button>
          {/*
            `<a>` puro, NÃO `next/link` (E9 · T9.2). `Link` faz prefetch e
            navegação client-side: apontá-lo para uma rota binária geraria o PDF
            **sem ninguém ter clicado**, toda vez que o botão entrasse na
            viewport, e faria o roteador tentar ler um PDF como payload RSC.

            O botão fica aqui, ao lado de "Voltar para a lista", e **fora** do
            `PainelAcoes`: exportar não depende de papel nem de estado (§6 —
            "quem enxerga o RNC", "qualquer"), então não é ação da matriz.
          */}
          <Button asChild variant="outline" size="sm">
            <a href={`/rnc/${rnc.id}/pdf`}>Exportar PDF</a>
          </Button>
          {/*
            §8 (T11.3): ao encerrar ineficaz, o RGQ pode abrir uma ação corretiva
            (RAC) vinculada — a abertura pré-preenche a forma "Registro de Saídas
            Não Conformes", a descrição e o `rncOrigemId`. Substitui o antigo
            número digitado; abertura opcional (§5.1).
          */}
          {rnc.status === StatusRnc.ENCERRADA_INEFICAZ && ehRgq(sessao.papel) && (
            <Button asChild size="sm">
              <Link href={`/rac/abertura?rncOrigem=${rnc.id}`}>
                Abrir ação corretiva (RAC)
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/*
        `passo !== null` **ou** alguma ação disponível. A RNC encerrada não tem
        próximo passo e mesmo assim tem `CORRIGIR` para o RGQ (§6 — o estado
        exigido para editar após assinatura é literalmente "qualquer"); manter só
        a primeira condição esconderia o botão exatamente onde ele é o único
        caminho de escrita que sobra.
      */}
      {(passo !== null || acoes.length > 0) && (
        <PainelAcoes
          rncId={rnc.id}
          acoes={acoes}
          passo={passo}
          candidatos={candidatos}
          setores={setores}
          responsavelAtual={
            rnc.responsavel === null ? null : { nome: rnc.responsavel.nome }
          }
        />
      )}

      <SecoesRnc rnc={rnc} corrigidos={corrigidos} />

      {/*
        Ações corretivas originadas (§8 do escopo do módulo RAC — E11 · T11.1).
        Server Component `async` próprio: lê os RAC vinculados sem visibilidade de
        RAC (quem vê o RNC já passou pela dele). Nasce vazia em pré-produção — o
        vínculo real chega no Plano 2.
      */}
      <RacsOriginados rncId={rnc.id} />

      <HistoricoRnc eventos={eventos} />
    </div>
  );
}
