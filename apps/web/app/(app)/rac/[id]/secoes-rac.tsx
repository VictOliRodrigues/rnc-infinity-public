import Link from 'next/link';
import type { ReactNode } from 'react';

import { StatusRac, TipoAcaoRac } from '@rnc/core';

import { CarimboAssinatura } from '@/components/rnc/carimbo-assinatura';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { RacDetalhe } from '@/lib/consulta-rac';
import { formatarData } from '@/lib/format';
import { rotuloFormaDeteccao } from '@/lib/forma-deteccao-rac';

import { ConcluirAcaoBotao } from './concluir-acao-rac';

/**
 * As seções do detalhe do RAC em leitura (§7.5) — espelha `secoes.tsx` do RNC.
 *
 * Documento em leitura: abertura, tratamento (ação imediata + análise), causa
 * raiz e desdobramentos, o plano de ação por linha, os desdobramentos, a
 * verificação (campo 10) e os vínculos. Seções ainda não preenchidas aparecem
 * esmaecidas com uma frase.
 *
 * Desde a E12: a **seção da verificação** (campo 10) em leitura com o carimbo do
 * RGQ, e o plano de ação com o botão "Concluir" **por linha** para o responsável
 * dela (quando o RAC está em tratamento) e o carimbo de quem concluiu.
 */

function Sim(valor: boolean | null): string {
  if (valor === null) return '—';
  return valor ? 'Sim' : 'Não';
}

/** Uma dupla rótulo/valor, com o traço para valor ausente. */
function Campo({ rotulo, valor }: { rotulo: string; valor: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs font-medium">{rotulo}</p>
      <div className="text-sm">{valor || '—'}</div>
    </div>
  );
}

export function SecoesRac({ rac, sessaoId }: { rac: RacDetalhe; sessaoId: string }) {
  const imediatas = rac.acoes.filter((acao) => acao.tipo === TipoAcaoRac.IMEDIATA);
  const corretivas = rac.acoes.filter((acao) => acao.tipo === TipoAcaoRac.CORRETIVA);
  const tratado = rac.acaoImediataEficaz !== null;
  // As ações só podem ser marcadas concluídas em EM_TRATAMENTO (§7.4).
  const emTratamento = rac.status === StatusRac.EM_TRATAMENTO;

  return (
    <div className="space-y-4">
      {/* Abertura (§7.1) */}
      <Card>
        <CardHeader>
          <CardTitle>Abertura</CardTitle>
          <CardDescription>Registro de Ação Corretiva — FOR 005.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Data da detecção" valor={formatarData(rac.dataDeteccao)} />
          <Campo rotulo="Data de abertura" valor={formatarData(rac.dataAbertura)} />
          <Campo rotulo="Responsável pelo processo" valor={rac.responsavelProcesso.nome} />
          <Campo rotulo="Setor" valor={rac.responsavelProcessoSetor.nome} />
          <Campo
            rotulo="Forma de detecção"
            valor={
              rac.formaDeteccaoRef
                ? `${rotuloFormaDeteccao(rac.formaDeteccao)} — ${rac.formaDeteccaoRef}`
                : rotuloFormaDeteccao(rac.formaDeteccao)
            }
          />
          {rac.rncOrigem && (
            <Campo
              rotulo="RNC de origem (§8)"
              valor={
                <Link href={`/rnc/${rac.rncOrigem.id}`} className="hover:underline">
                  {rac.rncOrigem.numero}
                </Link>
              }
            />
          )}
          {rac.novaAcaoDe && (
            <Campo
              rotulo="Nova Ação de (§4)"
              valor={
                <Link href={`/rac/${rac.novaAcaoDe.id}`} className="hover:underline">
                  {rac.novaAcaoDe.numero}
                </Link>
              }
            />
          )}
          <div className="sm:col-span-2">
            <Campo rotulo="Descrição da não conformidade (campo 1)" valor={rac.descricaoNc} />
          </div>
          <div className="sm:col-span-2">
            <Campo rotulo="Abrangência / efeito / impacto (campo 2)" valor={rac.abrangencia} />
          </div>
        </CardContent>
      </Card>

      {/* Tratamento — ação imediata e análise (campos 3, 4) */}
      <Card>
        <CardHeader>
          <CardTitle>Tratamento</CardTitle>
          <CardDescription>
            Ação imediata (campo 3) e análise da eficácia (campo 4).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!tratado ? (
            <p className="text-muted-foreground text-sm">
              Aguardando o tratamento do responsável pelo processo.
            </p>
          ) : (
            <>
              <div>
                <p className="text-muted-foreground mb-2 text-xs font-medium">Ações imediatas</p>
                <PlanoDeAcao
                  racId={rac.id}
                  acoes={imediatas}
                  comSetor={false}
                  sessaoId={sessaoId}
                  emTratamento={emTratamento}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo rotulo="A ação imediata foi eficaz?" valor={Sim(rac.acaoImediataEficaz)} />
                <Campo
                  rotulo="Responsável pela análise"
                  valor={rac.analiseResponsavel?.nome ?? '—'}
                />
                <Campo
                  rotulo="Data da análise"
                  valor={rac.analiseData ? formatarData(rac.analiseData) : '—'}
                />
                <div className="sm:col-span-2">
                  <Campo rotulo="Observações da análise" valor={rac.analiseObs} />
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Causa raiz e ações corretivas (campos 5, 6) — em todo RAC tratado, como
          o card dos desdobramentos logo abaixo. */}
      {tratado && (
        <Card>
          <CardHeader>
            <CardTitle>Causa raiz e ações corretivas</CardTitle>
            <CardDescription>Campos 5 e 6</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Campo rotulo="Causa raiz (campo 5)" valor={rac.causaRaiz} />
            <div>
              <p className="text-muted-foreground mb-2 text-xs font-medium">
                Ações corretivas (campo 6)
              </p>
              <PlanoDeAcao
                racId={rac.id}
                acoes={corretivas}
                comSetor
                sessaoId={sessaoId}
                emTratamento={emTratamento}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Desdobramentos ISO (campos 7, 8, 9) */}
      {tratado && (
        <Card>
          <CardHeader>
            <CardTitle>Desdobramentos ISO</CardTitle>
            <CardDescription>Campos 7, 8 e 9.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Campo
              rotulo="Atualizar Riscos e Oportunidades? (campo 7)"
              valor={Sim(rac.atualizarRiscos)}
            />
            <Campo
              rotulo="Pode ocorrer em outros processos? (campo 8)"
              valor={Sim(rac.podeOutrosProcessos)}
            />
            {rac.podeOutrosProcessos === true && (
              <div className="sm:col-span-2">
                <Campo rotulo="Onde mais pode ocorrer" valor={rac.podeOutrosProcessosDesc} />
              </div>
            )}
            <Campo
              rotulo="Necessita mudança no Sistema de Gestão? (campo 9)"
              valor={Sim(rac.necessitaMudancaSg)}
            />
          </CardContent>
        </Card>
      )}

      {/* Assinatura do responsável pelo processo (§7.2) */}
      {rac.assinadoResponsavelProcessoEm && (
        <Card>
          <CardHeader>
            <CardTitle>Assinatura do responsável pelo processo</CardTitle>
          </CardHeader>
          <CardContent>
            <CarimboAssinatura
              nome={rac.responsavelProcesso.nome}
              username={rac.responsavelProcesso.username}
              assinadoEm={rac.assinadoResponsavelProcessoEm}
            />
          </CardContent>
        </Card>
      )}

      {/* Verificação da eficácia (campo 10) — E12 */}
      <Card>
        <CardHeader>
          <CardTitle>Verificação da eficácia</CardTitle>
          <CardDescription>Campo 10 — Gestão da Qualidade.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {rac.assinadoRgqEm === null ? (
            <p className="text-muted-foreground text-sm">
              {rac.status === StatusRac.AGUARDANDO_VERIFICACAO
                ? 'Aguardando verificação de eficácia pela Gestão da Qualidade.'
                : 'Aguardando a conclusão do tratamento para começar a verificação.'}
            </p>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo rotulo="Responsável pela Gestão da Qualidade" valor={rac.rgq?.nome ?? '—'} />
                <Campo rotulo="Ação implementada?" valor={Sim(rac.implementado)} />
                <Campo rotulo="Ação eficaz?" valor={Sim(rac.eficaz)} />
                <div className="sm:col-span-2">
                  <Campo rotulo="Observações" valor={rac.verificacaoObs} />
                </div>
              </div>
              {rac.rgq && (
                <CarimboAssinatura
                  nome={rac.rgq.nome}
                  username={rac.rgq.username}
                  assinadoEm={rac.assinadoRgqEm}
                />
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** As linhas do plano de ação (campos 3 e 6) em leitura, com "Concluir" por linha. */
function PlanoDeAcao({
  racId,
  acoes,
  comSetor,
  sessaoId,
  emTratamento,
}: {
  racId: string;
  acoes: RacDetalhe['acoes'];
  comSetor: boolean;
  sessaoId: string;
  emTratamento: boolean;
}) {
  if (acoes.length === 0) {
    return <p className="text-muted-foreground text-sm">Nenhuma ação registrada.</p>;
  }

  return (
    <ul className="divide-y rounded-md border">
      {acoes.map((acao) => {
        // O botão "Concluir" aparece só para o dono da linha, só enquanto o RAC
        // está em tratamento e a ação ainda não foi concluída (§7.4). A guarda
        // fina é do banco.
        const podeConcluir = emTratamento && !acao.concluida && acao.responsavelId === sessaoId;

        return (
          <li key={acao.id} className="space-y-1 p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <p>{acao.descricao}</p>
              {podeConcluir && <ConcluirAcaoBotao racId={racId} racAcaoId={acao.id} />}
            </div>
            <p className="text-muted-foreground text-xs">
              Responsável: {acao.responsavel.nome}
              {comSetor && acao.setor ? ` · Setor: ${acao.setor.nome}` : ''} · Prazo:{' '}
              {formatarData(acao.prazo)}
              {' · '}
              {acao.concluida ? (
                <span className="text-green-600">
                  concluída
                  {acao.concluidaEm ? ` em ${formatarData(acao.concluidaEm)}` : ''}
                  {acao.concluidaPor ? ` por ${acao.concluidaPor.nome}` : ''}
                </span>
              ) : (
                <span className="text-amber-600">pendente</span>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
