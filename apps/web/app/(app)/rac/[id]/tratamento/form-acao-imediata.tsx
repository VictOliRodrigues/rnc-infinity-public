'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { criarAcaoImediataSchema } from '@rnc/core';

import { registrarAcaoImediataRac } from '@/app/actions/tratamento-rac';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { CandidatoRac } from '@/lib/candidatos-rac';

/**
 * Formulário da etapa 1 do tratamento (campos 3 e 4) — **sem assinatura**.
 *
 * Lista de ações imediatas (descrição, responsável, prazo — uma ou mais) e a
 * análise da eficácia (Sim/Não, responsável, data, observações). Valida com o
 * MESMO schema da action; sucesso navega para o detalhe (a etapa 2 fica
 * disponível a partir de lá).
 */

const CLASSES_SELECT =
  'border-input bg-background ring-offset-background focus-visible:ring-ring h-9 w-full rounded-md border px-3 py-1 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

type LinhaAcao = { descricao: string; responsavelId: string; prazo: string };

const LINHA_VAZIA: LinhaAcao = { descricao: '', responsavelId: '', prazo: '' };

export function FormAcaoImediata({
  racId,
  candidatos,
  hojeIso,
}: {
  racId: string;
  candidatos: readonly CandidatoRac[];
  hojeIso: string;
}) {
  const router = useRouter();

  const [acoes, setAcoes] = useState<LinhaAcao[]>([{ ...LINHA_VAZIA }]);
  const [acaoImediataEficaz, setAcaoImediataEficaz] = useState<boolean | null>(null);
  const [analiseResponsavelId, setAnaliseResponsavelId] = useState('');
  const [analiseData, setAnaliseData] = useState(hojeIso);
  const [analiseObs, setAnaliseObs] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  function atualizarAcao(indice: number, campo: keyof LinhaAcao, valor: string): void {
    setAcoes((atual) =>
      atual.map((linha, i) => (i === indice ? { ...linha, [campo]: valor } : linha)),
    );
  }

  function adicionarAcao(): void {
    setAcoes((atual) => [...atual, { ...LINHA_VAZIA }]);
  }

  function removerAcao(indice: number): void {
    setAcoes((atual) => (atual.length === 1 ? atual : atual.filter((_, i) => i !== indice)));
  }

  async function aoEnviar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    setErro(null);

    if (acaoImediataEficaz === null) {
      setErro('Informe se a ação imediata foi eficaz.');
      return;
    }

    const entrada = {
      racId,
      acoesImediatas: acoes,
      acaoImediataEficaz,
      analiseResponsavelId,
      analiseData,
      analiseObs: analiseObs === '' ? undefined : analiseObs,
    };

    const analise = criarAcaoImediataSchema(hojeIso).safeParse(entrada);
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setEnviando(true);
    try {
      const resultado = await registrarAcaoImediataRac(entrada);
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }
      router.push(`/rac/${racId}`);
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={aoEnviar} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Etapa 1 — Ação imediata e análise</CardTitle>
          <CardDescription>
            Uma ou mais ações de contenção e a análise da eficácia. Não pede
            assinatura — ela vem na etapa 2.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Ações imediatas (campo 3)</legend>
            {acoes.map((linha, indice) => (
              <div key={indice} className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`acao-descricao-${indice}`}>Descrição</Label>
                  <Textarea
                    id={`acao-descricao-${indice}`}
                    rows={2}
                    value={linha.descricao}
                    onChange={(evento) => atualizarAcao(indice, 'descricao', evento.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`acao-resp-${indice}`}>Responsável</Label>
                  <select
                    id={`acao-resp-${indice}`}
                    className={CLASSES_SELECT}
                    value={linha.responsavelId}
                    onChange={(evento) => atualizarAcao(indice, 'responsavelId', evento.target.value)}
                  >
                    <option value="">Selecione…</option>
                    {candidatos.map((pessoa) => (
                      <option key={pessoa.id} value={pessoa.id}>
                        {pessoa.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`acao-prazo-${indice}`}>Prazo</Label>
                  <Input
                    id={`acao-prazo-${indice}`}
                    type="date"
                    value={linha.prazo}
                    onChange={(evento) => atualizarAcao(indice, 'prazo', evento.target.value)}
                  />
                </div>
                {acoes.length > 1 && (
                  <div className="sm:col-span-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removerAcao(indice)}
                    >
                      Remover ação
                    </Button>
                  </div>
                )}
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={adicionarAcao}>
              Adicionar ação imediata
            </Button>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">
              A ação imediata foi eficaz? (campo 4) <span aria-hidden="true">*</span>
            </legend>
            <p className="text-muted-foreground text-xs">
              A resposta registra o resultado da contenção. Em qualquer caso, a etapa 2
              pede a causa raiz (campo 5) e as ações corretivas (campo 6).
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                { valor: true, rotulo: 'Sim' },
                { valor: false, rotulo: 'Não' },
              ].map((opcao) => (
                <label
                  key={String(opcao.valor)}
                  className="hover:bg-accent flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm"
                >
                  <input
                    type="radio"
                    name="acaoImediataEficaz"
                    className="accent-primary size-4"
                    checked={acaoImediataEficaz === opcao.valor}
                    onChange={() => setAcaoImediataEficaz(opcao.valor)}
                  />
                  {opcao.rotulo}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="analiseResponsavelId">
                Responsável pela análise <span aria-hidden="true">*</span>
              </Label>
              <select
                id="analiseResponsavelId"
                className={CLASSES_SELECT}
                value={analiseResponsavelId}
                onChange={(evento) => setAnaliseResponsavelId(evento.target.value)}
                required
              >
                <option value="">Selecione…</option>
                {candidatos.map((pessoa) => (
                  <option key={pessoa.id} value={pessoa.id}>
                    {pessoa.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="analiseData">
                Data da análise <span aria-hidden="true">*</span>
              </Label>
              <Input
                id="analiseData"
                type="date"
                value={analiseData}
                max={hojeIso}
                onChange={(evento) => setAnaliseData(evento.target.value)}
                required
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="analiseObs">Observações da análise</Label>
              <Textarea
                id="analiseObs"
                rows={4}
                value={analiseObs}
                onChange={(evento) => setAnaliseObs(evento.target.value)}
              />
            </div>
          </div>

          {erro !== null && (
            <p role="alert" className="text-destructive text-sm">
              {erro}
            </p>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={enviando}>
              {enviando ? 'Registrando…' : 'Registrar etapa 1'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
