'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import {
  FormaDeteccao,
  ROTULO_REF_POR_FORMA,
  criarAberturaRacSchema,
  exigeFormaDeteccaoRef,
} from '@rnc/core';

import { abrirRac } from '@/app/actions/rac';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { CandidatoRac, SetorRac } from '@/lib/candidatos-rac';
import { FORMAS_SELECIONAVEIS, rotuloFormaDeteccao } from '@/lib/forma-deteccao-rac';

/**
 * Formulário de abertura do RAC (§7.1) — **sem assinatura** (a abertura é ato
 * administrativo, como a designação do RNC).
 *
 * A forma de detecção governa um campo condicional (`exigeFormaDeteccaoRef`), com
 * o rótulo próprio de cada forma (`ROTULO_REF_POR_FORMA`). Quando a abertura vem
 * de um RNC reprovado (`origem`), a forma trava em "Registro de Saídas Não
 * Conformes", a descrição é pré-preenchida e o vínculo (`rncOrigemId`) viaja. Ao
 * escolher o responsável pelo processo, o setor é preenchido do cadastro dele
 * (editável).
 *
 * Valida com o MESMO schema da action e substitui o formulário pelo número
 * gerado no sucesso.
 */

const CLASSES_SELECT =
  'border-input bg-background ring-offset-background focus-visible:ring-ring h-9 w-full rounded-md border px-3 py-1 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

export function FormAberturaRac({
  candidatos,
  setores,
  hojeIso,
  origem,
  novaAcao,
}: {
  candidatos: readonly CandidatoRac[];
  setores: readonly SetorRac[];
  hojeIso: string;
  origem: { id: string; numero: string; descricao: string } | null;
  novaAcao: { id: string; numero: string; descricao: string; abrangencia: string } | null;
}) {
  const [dataDeteccao, setDataDeteccao] = useState(hojeIso);
  const [responsavelProcessoId, setResponsavelProcessoId] = useState('');
  const [responsavelProcessoSetorId, setResponsavelProcessoSetorId] = useState('');
  const [formaDeteccao, setFormaDeteccao] = useState<FormaDeteccao>(
    origem ? FormaDeteccao.REGISTRO_SAIDAS_NAO_CONFORMES : FormaDeteccao.AUDITORIA_INTERNA,
  );
  const [formaDeteccaoRef, setFormaDeteccaoRef] = useState('');
  const [descricaoNc, setDescricaoNc] = useState(origem?.descricao ?? novaAcao?.descricao ?? '');
  const [abrangencia, setAbrangencia] = useState(novaAcao?.abrangencia ?? '');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [criado, setCriado] = useState<{ id: string; numero: string } | null>(null);

  // Vindo de um RNC reprovado, a forma trava (§5.1/§8).
  const formaTravada = origem !== null;
  const mostraRef = exigeFormaDeteccaoRef(formaDeteccao);
  const rotuloRef = ROTULO_REF_POR_FORMA[formaDeteccao] ?? 'Referência';

  /** Ao escolher a pessoa, preenche o setor do cadastro dela (editável). */
  function aoEscolherResponsavel(id: string): void {
    setResponsavelProcessoId(id);
    const pessoa = candidatos.find((candidato) => candidato.id === id);
    if (pessoa) setResponsavelProcessoSetorId(pessoa.setorId);
  }

  async function aoEnviar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    setErro(null);

    const entrada = {
      dataDeteccao,
      responsavelProcessoId,
      responsavelProcessoSetorId,
      formaDeteccao,
      formaDeteccaoRef: formaDeteccaoRef === '' ? undefined : formaDeteccaoRef,
      descricaoNc,
      abrangencia,
    };

    const analise = criarAberturaRacSchema(hojeIso).safeParse(entrada);
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setEnviando(true);
    try {
      const resultado = await abrirRac({
        ...entrada,
        rncOrigemId: origem?.id,
        novaAcaoDeId: novaAcao?.id,
      });
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }
      setCriado({ id: resultado.id, numero: resultado.numero });
    } finally {
      setEnviando(false);
    }
  }

  if (criado !== null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>RAC aberto</CardTitle>
          <CardDescription>
            O registro <strong>{criado.numero}</strong> foi criado e o responsável pelo processo já
            o vê nas pendências.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex gap-2">
          <Button asChild>
            <Link href={`/rac/${criado.id}`}>Abrir o RAC</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/rac">Voltar à lista</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <form onSubmit={aoEnviar} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Abertura</CardTitle>
          <CardDescription>
            Campos marcados com <span aria-hidden="true">*</span> são obrigatórios.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {origem !== null && (
            <p className="text-muted-foreground rounded-md border border-dashed p-3 text-sm">
              A partir do RNC <strong>{origem.numero}</strong> (reprovado). A forma de detecção está
              travada em "Registro de Saídas Não Conformes" e o vínculo será gravado.
            </p>
          )}

          {novaAcao !== null && (
            <p className="text-muted-foreground rounded-md border border-dashed p-3 text-sm">
              <strong>Nova Ação</strong> encadeada do RAC <strong>{novaAcao.numero}</strong>{' '}
              (encerrado ineficaz). A descrição e a abrangência vêm pré-preenchidas do RAC anterior;
              o vínculo será gravado.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dataDeteccao">
                Data da detecção <span aria-hidden="true">*</span>
              </Label>
              <Input
                id="dataDeteccao"
                type="date"
                value={dataDeteccao}
                max={hojeIso}
                onChange={(evento) => setDataDeteccao(evento.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="responsavelProcessoId">
                Responsável pelo processo <span aria-hidden="true">*</span>
              </Label>
              <select
                id="responsavelProcessoId"
                className={CLASSES_SELECT}
                value={responsavelProcessoId}
                onChange={(evento) => aoEscolherResponsavel(evento.target.value)}
                required
              >
                <option value="">Selecione…</option>
                {candidatos.map((pessoa) => (
                  <option key={pessoa.id} value={pessoa.id}>
                    {pessoa.nome} ({pessoa.username})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="responsavelProcessoSetorId">
                Setor do responsável <span aria-hidden="true">*</span>
              </Label>
              <select
                id="responsavelProcessoSetorId"
                className={CLASSES_SELECT}
                value={responsavelProcessoSetorId}
                onChange={(evento) => setResponsavelProcessoSetorId(evento.target.value)}
                required
              >
                <option value="">Selecione…</option>
                {setores.map((setor) => (
                  <option key={setor.id} value={setor.id}>
                    {setor.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="formaDeteccao">
                Forma de detecção <span aria-hidden="true">*</span>
              </Label>
              <select
                id="formaDeteccao"
                className={CLASSES_SELECT}
                value={formaDeteccao}
                disabled={formaTravada}
                onChange={(evento) => setFormaDeteccao(evento.target.value as FormaDeteccao)}
                required
              >
                {FORMAS_SELECIONAVEIS.map((forma) => (
                  <option key={forma} value={forma}>
                    {rotuloFormaDeteccao(forma)}
                  </option>
                ))}
              </select>
            </div>

            {mostraRef && (
              <div className="space-y-2">
                <Label htmlFor="formaDeteccaoRef">
                  {rotuloRef} <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="formaDeteccaoRef"
                  value={formaDeteccaoRef}
                  onChange={(evento) => setFormaDeteccaoRef(evento.target.value)}
                  required
                />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="descricaoNc">
              Descrição da não conformidade (campo 1) <span aria-hidden="true">*</span>
            </Label>
            <Textarea
              id="descricaoNc"
              value={descricaoNc}
              onChange={(evento) => setDescricaoNc(evento.target.value)}
              rows={5}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="abrangencia">
              Abrangência / efeito / impacto (campo 2) <span aria-hidden="true">*</span>
            </Label>
            <Textarea
              id="abrangencia"
              value={abrangencia}
              onChange={(evento) => setAbrangencia(evento.target.value)}
              rows={4}
              required
            />
          </div>

          {erro !== null && (
            <p role="alert" className="text-destructive text-sm">
              {erro}
            </p>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={enviando}>
              {enviando ? 'Abrindo…' : 'Abrir RAC'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
