import type { ReactNode } from 'react';

import { CarimboAssinatura } from '@/components/rnc/carimbo-assinatura';
import { cn } from '@/lib/utils';
import { rotuloDisposicao } from '@/lib/disposicoes-rnc';
import { formatarData } from '@/lib/format';
import { rotulosDosTipos } from '@/lib/tipos-rnc';
import {
  encerramentoDo,
  estadoEficacia,
  estadoTratativa,
  type EstadoSecao,
} from '@/lib/detalhe-rnc';
import type { RncDetalhe } from '@/lib/consulta-rnc';

/**
 * As três seções do FOR 004 em leitura (escopo §5.8) — E5 · T5.4.
 *
 * Emitente → Tratativa → Eficácia, na ordem do formulário em papel. Seção
 * preenchida mostra o conteúdo e o **carimbo de assinatura**; seção não
 * preenchida aparece **esmaecida com o status** ("aguardando designação",
 * "aguardando tratativa de Fulano"), como §5.8 exige.
 *
 * Quem decide o estado de cada seção é `lib/detalhe-rnc.ts` — regra pura e
 * testada. Este arquivo só desenha.
 *
 * Server Component: sem estado, efeito ou handler. O carimbo sai do
 * `CarimboAssinatura` já existente (E2), que é a fonte única do enunciado (§4) —
 * nenhuma tela monta esse texto na mão.
 *
 * **Marca de campo corrigido (E8 · T8.3).** Um campo alterado depois da
 * assinatura ganha a marca textual "corrigido", derivada do **log** (T8.2) e não
 * de coluna nova: a tela já carrega o histórico para desenhá-lo, então a marca
 * custa zero consulta e tem uma fonte só. A marca é **texto**, nunca só cor —
 * mesma regra do "Parado há" (E5) —, e o `title` remete ao histórico, onde estão
 * o valor anterior, o novo e a justificativa.
 *
 * `corrigidos` é **opcional com default `[]`** porque `SecaoEmitente` e
 * `SecaoTratativa` são reaproveitadas pelas telas de tratativa (E6) e verificação
 * (E7), que mostram as seções anteriores em leitura e não carregam o log.
 */

/** Nenhum campo corrigido — o default das seções reaproveitadas. */
const SEM_CORRECAO: readonly string[] = [];

/** Um par rótulo/valor do documento. Valor ausente vira traço, nunca vazio. */
function Campo({
  rotulo,
  children,
  className,
  corrigido = false,
}: {
  rotulo: string;
  children?: ReactNode;
  className?: string;
  /** Alterado por correção pós-assinatura (§6) — a marca sai do log. */
  corrigido?: boolean;
}) {
  const vazio = children === null || children === undefined || children === '';

  return (
    <div className={cn('space-y-1', className)}>
      <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs font-medium">
        {rotulo}
        {corrigido && (
          <span
            className="text-amber-700 dark:text-amber-400"
            title="Campo corrigido após a assinatura. O valor anterior e a justificativa estão no histórico de alterações."
          >
            (corrigido)
          </span>
        )}
      </p>
      <div className="text-sm break-words whitespace-pre-wrap">
        {vazio ? <span className="text-muted-foreground">—</span> : children}
      </div>
    </div>
  );
}

/**
 * Moldura de uma seção.
 *
 * Quando não está preenchida, o bloco inteiro é esmaecido e recebe
 * `aria-disabled`: a cor sozinha não comunica "ainda não chegou" para quem usa
 * leitor de tela, e a frase de status entra no lugar do conteúdo.
 */
function Secao({
  titulo,
  numero,
  estado,
  children,
}: {
  titulo: string;
  numero: number;
  estado: EstadoSecao;
  children: ReactNode;
}) {
  return (
    <section
      aria-disabled={!estado.preenchida}
      className={cn(
        'bg-card space-y-4 rounded-lg border p-4',
        !estado.preenchida && 'opacity-60',
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-2">
        <h2 className="text-base font-semibold">
          {numero}. {titulo}
        </h2>
        {estado.aguardando !== null && (
          <p className="text-muted-foreground text-xs">{estado.aguardando}</p>
        )}
      </div>

      {children}
    </section>
  );
}

/**
 * Seção 1 — Emitente (§5.4), em leitura.
 *
 * **Exportada** porque a tela de tratativa (E6 · T6.3) a reaproveita: §5.6 pede
 * "topo com bloco somente leitura de tudo o que o emitente preencheu, incluindo
 * o carimbo de assinatura", e isso é exatamente esta seção. Reescrevê-la lá
 * criaria duas versões do mesmo bloco para divergirem na primeira mudança de
 * campo.
 *
 * A seção 1 nasce assinada: a abertura só grava depois da assinatura (E4), então
 * ela nunca aparece esmaecida na prática.
 */
export function SecaoEmitente({
  rnc,
  corrigidos = SEM_CORRECAO,
}: {
  rnc: RncDetalhe;
  corrigidos?: readonly string[];
}) {
  return (
    <Secao
      numero={1}
      titulo="Identificação e emitente"
      estado={{ preenchida: rnc.assinadoEmitenteEm !== null, aguardando: null }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="RNC Nº">{rnc.numero}</Campo>
        <Campo rotulo="Data de abertura">{formatarData(rnc.dataAbertura)}</Campo>
        <Campo rotulo="Emitente">{rnc.emitente.nome}</Campo>
        <Campo rotulo="Setor do emitente">{rnc.emitenteSetor.nome}</Campo>
        <Campo
          rotulo="Data do ocorrido"
          corrigido={corrigidos.includes('dataOcorrido')}
        >
          {formatarData(rnc.dataOcorrido)}
        </Campo>
        <Campo
          rotulo="Não conformidade identificada"
          corrigido={corrigidos.includes('tipos')}
        >
          {rotulosDosTipos(rnc.tipos).join(' · ')}
        </Campo>
        <Campo
          rotulo="Cliente / fornecedor envolvido"
          className="sm:col-span-2"
          corrigido={corrigidos.includes('terceiroEnvolvido')}
        >
          {rnc.terceiroEnvolvido}
        </Campo>
        <Campo
          rotulo="Descrição detalhada"
          className="sm:col-span-2"
          corrigido={corrigidos.includes('descricao')}
        >
          {rnc.descricao}
        </Campo>
      </div>

      {rnc.assinadoEmitenteEm !== null && (
        <CarimboAssinatura
          nome={rnc.emitente.nome}
          username={rnc.emitente.username}
          assinadoEm={rnc.assinadoEmitenteEm}
          className="border-t pt-3"
        />
      )}
    </Secao>
  );
}

/**
 * Seção 2 — Tratativa (§5.6), em leitura.
 *
 * **Exportada** porque a tela de verificação (E7 · T7.1) a reaproveita: §5.7 pede
 * "topo com **as duas seções anteriores** em leitura", e esta é a segunda.
 * Reescrevê-la lá criaria duas versões do mesmo bloco para divergirem na
 * primeira mudança de campo — o mesmo motivo pelo qual `SecaoEmitente` foi
 * exportada em E6.
 */
export function SecaoTratativa({
  rnc,
  corrigidos = SEM_CORRECAO,
}: {
  rnc: RncDetalhe;
  corrigidos?: readonly string[];
}) {
  return (
    <Secao numero={2} titulo="Tratativa" estado={estadoTratativa(rnc)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Responsável">{rnc.responsavel?.nome}</Campo>
        <Campo rotulo="Setor do responsável">{rnc.responsavelSetor?.nome}</Campo>
        <Campo rotulo="Designado por">{rnc.designadoPor?.nome}</Campo>
        <Campo rotulo="Designado em">
          {rnc.designadoEm === null ? undefined : formatarData(rnc.designadoEm)}
        </Campo>
        <Campo
          rotulo="Disposição"
          className="sm:col-span-2"
          corrigido={corrigidos.includes('disposicoes')}
        >
          {rnc.disposicoes.length === 0
            ? undefined
            : rnc.disposicoes.map(rotuloDisposicao).join(' · ')}
        </Campo>
        <Campo
          rotulo="Outra disposição"
          className="sm:col-span-2"
          corrigido={corrigidos.includes('disposicaoOutro')}
        >
          {rnc.disposicaoOutro}
        </Campo>
        <Campo
          rotulo="Descrição detalhada da disposição"
          className="sm:col-span-2"
          corrigido={corrigidos.includes('descricaoDisposicao')}
        >
          {rnc.descricaoDisposicao}
        </Campo>
        <Campo
          rotulo="Data da resolução"
          corrigido={corrigidos.includes('dataResolucao')}
        >
          {rnc.dataResolucao === null ? undefined : formatarData(rnc.dataResolucao)}
        </Campo>
      </div>

      {rnc.assinadoResponsavelEm !== null && rnc.responsavel !== null && (
        <CarimboAssinatura
          nome={rnc.responsavel.nome}
          username={rnc.responsavel.username}
          assinadoEm={rnc.assinadoResponsavelEm}
          className="border-t pt-3"
        />
      )}
    </Secao>
  );
}

/**
 * Faixa de encerramento (E7 · T7.2 e T7.3) — o desfecho no topo do documento.
 *
 * Some por completo enquanto a RNC está viva (`encerramentoDo` devolve `null`).
 * Quem decide o texto e o destaque é `lib/detalhe-rnc.ts`; este bloco só desenha.
 *
 * O destaque não depende só da cor: rótulo e valor são texto, porque o nº da RAC
 * é a única ponta que liga esta RNC à ação corretiva de fora do sistema (§12), e
 * a justificativa é a única explicação de um cancelamento (§6).
 */
function FaixaEncerramento({ rnc }: { rnc: RncDetalhe }) {
  const encerramento = encerramentoDo(rnc);
  if (encerramento === null) return null;

  return (
    <section className="bg-muted/40 space-y-2 rounded-lg border p-4">
      <p className="text-sm font-medium">{encerramento.titulo}</p>

      {encerramento.destaque !== null && (
        <div className="space-y-1">
          <p className="text-muted-foreground text-xs font-medium">
            {encerramento.destaque.rotulo}
          </p>
          <p className="text-destructive text-base font-semibold break-words whitespace-pre-wrap">
            {encerramento.destaque.valor}
          </p>
        </div>
      )}
    </section>
  );
}

export function SecoesRnc({
  rnc,
  corrigidos = SEM_CORRECAO,
}: {
  rnc: RncDetalhe;
  /**
   * Campos alterados por correção pós-assinatura (T8.3), derivados do log.
   * Opcional com default vazio — ver nota do módulo.
   */
  corrigidos?: readonly string[];
}) {
  const eficacia = estadoEficacia(rnc);

  return (
    <div className="space-y-4">
      {/* ── Desfecho, quando já há um (§5.7 e §6) ──────────────────── */}
      <FaixaEncerramento rnc={rnc} />

      {/* ── Seção 1 — Emitente (§5.4) ──────────────────────────────── */}
      <SecaoEmitente rnc={rnc} corrigidos={corrigidos} />

      {/* ── Seção 2 — Tratativa (§5.6) ─────────────────────────────── */}
      <SecaoTratativa rnc={rnc} corrigidos={corrigidos} />

      {/* ── Seção 3 — Verificação da eficácia (§5.7) ───────────────── */}
      <Secao numero={3} titulo="Verificação da eficácia" estado={eficacia}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Responsável pela Gestão da Qualidade">{rnc.rgq?.nome}</Campo>
          <Campo
            rotulo="Data da reinspeção"
            corrigido={corrigidos.includes('dataReinspecao')}
          >
            {rnc.dataReinspecao === null ? undefined : formatarData(rnc.dataReinspecao)}
          </Campo>
          {/*
            "A solução foi adequada?" NÃO tem marca de corrigido, e não por
            esquecimento: ela não é corrigível (decisão 4 do plano de E8) —
            mudá-la trocaria o desfecho gravado e seria reabertura pela porta dos
            fundos (§3).
          */}
          <Campo rotulo="A solução foi adequada?">
            {rnc.solucaoAdequada === null ? undefined : rnc.solucaoAdequada ? 'Sim' : 'Não'}
          </Campo>
          {/*
            Nº da RAC em destaque quando a solução não foi adequada (§5.7): é o
            número que amarra esta RNC à ação corretiva, e some no meio do
            documento se for exibido como campo comum.
          */}
          <Campo rotulo="Nº da RAC" corrigido={corrigidos.includes('numeroRacLegado')}>
            {rnc.numeroRacLegado === null ? undefined : (
              <span className="text-destructive font-semibold">{rnc.numeroRacLegado}</span>
            )}
          </Campo>
          <Campo
            rotulo="Observações"
            className="sm:col-span-2"
            corrigido={corrigidos.includes('observacoes')}
          >
            {rnc.observacoes}
          </Campo>
        </div>

        {rnc.assinadoRgqEm !== null && rnc.rgq !== null && (
          <CarimboAssinatura
            nome={rnc.rgq.nome}
            username={rnc.rgq.username}
            assinadoEm={rnc.assinadoRgqEm}
            className="border-t pt-3"
          />
        )}
      </Secao>
    </div>
  );
}
