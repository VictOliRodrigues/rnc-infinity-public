'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Bell } from 'lucide-react';

import type { GrupoPendencia, GrupoPendenciaRac, StatusRac, StatusRnc } from '@rnc/core';

import { listarMinhasPendencias, listarMinhasPendenciasRac } from '@/app/actions/pendencias';
import { ParadoHaRac } from '@/components/rac/parado-ha-rac';
import { ParadoHa } from '@/components/rnc/parado-ha';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatarData } from '@/lib/format';
import { rotaPendencia, tituloPendencia } from '@/lib/rota-pendencia';
import { rotaPendenciaRac, tituloPendenciaRac } from '@/lib/rota-pendencia-rac';

/**
 * Ícone de pendências com contador + modal (escopo §5.3) — E5 · T5.3.
 *
 * O **contador** vem pronto do servidor (`contarPendencias` no layout, uma
 * consulta por navegação); a **lista** é buscada sob demanda, quando o modal
 * abre. É a divisão que mantém o pedágio de toda navegação em uma consulta só e
 * ainda assim entrega o conteúdo completo a quem clica.
 *
 * **Quem oculta grupo vazio é este componente, não a consulta.** A consulta
 * devolve todos os grupos do perfil, mesmo sem itens — dado previsível é dado
 * testável. Aqui: se algum grupo tem item, os vazios somem (senão o grupo
 * pessoal do RGQ, quase sempre vazio, viraria ruído permanente); se **todos**
 * estão vazios, aparece uma frase única de "nada pendente".
 *
 * `rotaPendencia` vem de `lib/rota-pendencia.ts`, e não de `lib/pendencias.ts`:
 * este é um Client Component e aquele módulo importa o Prisma.
 */

/** O que o modal precisa saber de cada linha — espelha o `select` da consulta. */
type ItemPendencia = {
  id: string;
  numero: string;
  status: StatusRnc;
  dataAbertura: Date;
  designadoEm: Date | null;
  assinadoResponsavelEm: Date | null;
  emitente: { nome: string };
  emitenteSetor: { nome: string };
};

type GrupoListado = { grupo: GrupoPendencia; itens: ItemPendencia[] };

/** Uma linha de pendência de RAC — espelha o `select` de `listarPendenciasRac`. */
type ItemPendenciaRac = {
  id: string;
  numero: string;
  status: StatusRac;
  dataAbertura: Date;
  assinadoResponsavelProcessoEm: Date | null;
  responsavelProcesso: { nome: string };
  responsavelProcessoSetor: { nome: string };
};

type GrupoRacListado = { grupo: GrupoPendenciaRac; itens: ItemPendenciaRac[] };

export function SinoPendencias({ total }: { total: number }) {
  const [aberto, setAberto] = useState(false);
  const [grupos, setGrupos] = useState<GrupoListado[] | null>(null);
  const [gruposRac, setGruposRac] = useState<GrupoRacListado[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function abrir(): Promise<void> {
    setAberto(true);
    setCarregando(true);
    setErro(null);

    try {
      // Sempre relê ao abrir: o contador pode ter vindo de uma navegação de
      // minutos atrás, e o modal é onde a pessoa decide o que fazer agora. RNC e
      // RAC vêm em paralelo — o sino soma os dois (§7.4 do módulo).
      const [rnc, rac] = await Promise.all([
        listarMinhasPendencias(),
        listarMinhasPendenciasRac(),
      ]);
      setGrupos(rnc as unknown as GrupoListado[]);
      setGruposRac(rac as unknown as GrupoRacListado[]);
    } catch {
      // Mensagem própria e genérica: sessão expirada é o caso comum, e o Next
      // redige o texto do erro lançado por server action em produção.
      setErro('Não foi possível carregar as pendências. Atualize a página e tente de novo.');
    } finally {
      setCarregando(false);
    }
  }

  const comItens = (grupos ?? []).filter((grupo) => grupo.itens.length > 0);
  const comItensRac = (gruposRac ?? []).filter((grupo) => grupo.itens.length > 0);
  const carregou = grupos !== null && gruposRac !== null;
  const nadaPendente = carregou && comItens.length === 0 && comItensRac.length === 0;
  // Um instante só para o modal inteiro — mesma razão da lista.
  const agora = new Date();

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={abrir}
        className="relative"
        aria-label={
          total === 0
            ? 'Pendências: nenhuma'
            : `Pendências: ${total} ${total === 1 ? 'item' : 'itens'}`
        }
      >
        <Bell className="size-4" aria-hidden="true" />
        {total > 0 && (
          <span className="bg-destructive text-destructive-foreground absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full text-[10px] font-medium">
            {/* Acima de 99 o número não caberia no círculo e viraria borrão. */}
            {total > 99 ? '99+' : total}
          </span>
        )}
      </Button>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Pendências</DialogTitle>
            <DialogDescription>
              O que está esperando por você, do mais antigo para o mais recente.
            </DialogDescription>
          </DialogHeader>

          {carregando && (
            <p className="text-muted-foreground py-6 text-center text-sm">Carregando…</p>
          )}

          {erro && <p className="text-destructive py-6 text-center text-sm">{erro}</p>}

          {!carregando && !erro && nadaPendente && (
            <p className="text-muted-foreground py-6 text-center text-sm">
              Nada pendente para você no momento.
            </p>
          )}

          {!carregando && !erro && comItens.length > 0 && (
            <div className="space-y-5">
              {comItens.map((grupo) => (
                <section key={grupo.grupo} className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    {tituloPendencia(grupo.grupo)}{' '}
                    <span className="text-muted-foreground font-normal">
                      ({grupo.itens.length})
                    </span>
                  </h3>

                  <ul className="divide-y rounded-md border">
                    {grupo.itens.map((item) => (
                      <li key={item.id}>
                        <Link
                          href={rotaPendencia(grupo.grupo, item.id)}
                          onClick={() => setAberto(false)}
                          className="hover:bg-accent flex items-center justify-between gap-3 p-3 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="font-medium">{item.numero}</span>
                            <span className="text-muted-foreground block truncate text-xs">
                              {item.emitente.nome} · {item.emitenteSetor.nome} ·{' '}
                              {formatarData(item.dataAbertura)}
                            </span>
                          </span>

                          {/* O tempo parado em cada linha é exigência de §5.3. */}
                          <ParadoHa
                            marcos={{
                              status: item.status,
                              dataAbertura: item.dataAbertura,
                              designadoEm: item.designadoEm,
                              assinadoResponsavelEm: item.assinadoResponsavelEm,
                            }}
                            agora={agora}
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          {/* Pendências de RAC (§7.4 do módulo) — seção própria, do responsável
              pelo processo. */}
          {!carregando && !erro && comItensRac.length > 0 && (
            <div className="space-y-5">
              {comItensRac.map((grupo) => (
                <section key={grupo.grupo} className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    {tituloPendenciaRac(grupo.grupo)}{' '}
                    <span className="text-muted-foreground font-normal">
                      ({grupo.itens.length})
                    </span>
                  </h3>

                  <ul className="divide-y rounded-md border">
                    {grupo.itens.map((item) => (
                      <li key={item.id}>
                        <Link
                          href={rotaPendenciaRac(grupo.grupo, item.id)}
                          onClick={() => setAberto(false)}
                          className="hover:bg-accent flex items-center justify-between gap-3 p-3 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="font-medium">{item.numero}</span>
                            <span className="text-muted-foreground block truncate text-xs">
                              {item.responsavelProcesso.nome} ·{' '}
                              {item.responsavelProcessoSetor.nome} ·{' '}
                              {formatarData(item.dataAbertura)}
                            </span>
                          </span>

                          <ParadoHaRac
                            marcos={{
                              status: item.status,
                              dataAbertura: item.dataAbertura,
                              assinadoResponsavelProcessoEm:
                                item.assinadoResponsavelProcessoEm,
                            }}
                            agora={agora}
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
