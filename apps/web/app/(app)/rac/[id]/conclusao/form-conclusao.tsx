'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { criarConclusaoTratamentoSchema } from '@rnc/core';

import { concluirTratamentoRac } from '@/app/actions/tratamento-rac';
import { ModalAssinatura } from '@/components/rnc/modal-assinatura';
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
import type { CandidatoRac, SetorRac } from '@/lib/candidatos-rac';

/**
 * Formulário da etapa 2 do tratamento (campos 5, 6, 7, 8, 9) — **com assinatura**
 * do responsável pelo processo (reusa o `ModalAssinatura` do RNC).
 *
 * A causa raiz e as ações corretivas são obrigatórias em **todo** RAC — a eficácia
 * da ação imediata (campo 4) não as dispensa (§4 do módulo, correção de
 * 05/08/2026). Os três desdobramentos ISO são sempre respondidos. Valida com o
 * MESMO schema da action e só então abre o modal de assinatura.
 */

const CLASSES_SELECT =
  'border-input bg-background ring-offset-background focus-visible:ring-ring h-9 w-full rounded-md border px-3 py-1 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

type LinhaCorretiva = {
  descricao: string;
  responsavelId: string;
  setorId: string;
  prazo: string;
};

const LINHA_VAZIA: LinhaCorretiva = { descricao: '', responsavelId: '', setorId: '', prazo: '' };

/** Um par de rádios Sim/Não sobre um booleano que começa indefinido. */
function SimNao({
  nome,
  valor,
  onChange,
}: {
  nome: string;
  valor: boolean | null;
  onChange: (valor: boolean) => void;
}) {
  return (
    <div className="flex gap-4">
      {[
        { valor: true, rotulo: 'Sim' },
        { valor: false, rotulo: 'Não' },
      ].map((opcao) => (
        <label key={String(opcao.valor)} className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="radio"
            name={nome}
            className="accent-primary size-4"
            checked={valor === opcao.valor}
            onChange={() => onChange(opcao.valor)}
          />
          {opcao.rotulo}
        </label>
      ))}
    </div>
  );
}

export function FormConclusao({
  racId,
  candidatos,
  setores,
  hojeIso,
}: {
  racId: string;
  candidatos: readonly CandidatoRac[];
  setores: readonly SetorRac[];
  hojeIso: string;
}) {
  const router = useRouter();

  const [causaRaiz, setCausaRaiz] = useState('');
  const [corretivas, setCorretivas] = useState<LinhaCorretiva[]>([{ ...LINHA_VAZIA }]);
  const [atualizarRiscos, setAtualizarRiscos] = useState<boolean | null>(null);
  const [podeOutrosProcessos, setPodeOutrosProcessos] = useState<boolean | null>(null);
  const [podeOutrosProcessosDesc, setPodeOutrosProcessosDesc] = useState('');
  const [necessitaMudancaSg, setNecessitaMudancaSg] = useState<boolean | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [modalAberto, setModalAberto] = useState(false);

  function atualizarCorretiva(indice: number, campo: keyof LinhaCorretiva, valor: string): void {
    setCorretivas((atual) =>
      atual.map((linha, i) => (i === indice ? { ...linha, [campo]: valor } : linha)),
    );
  }

  /** Entrada como o schema a espera (sem a senha, que só o modal coleta). */
  function montarEntrada() {
    return {
      racId,
      // Vão CRUS: o vazio é recusado pelo próprio schema, com a mensagem do campo
      // ("Informe a causa raiz…"). Mandar `undefined` traria o "Required" genérico.
      causaRaiz,
      acoesCorretivas: corretivas,
      atualizarRiscos: atualizarRiscos ?? undefined,
      podeOutrosProcessos: podeOutrosProcessos ?? undefined,
      podeOutrosProcessosDesc:
        podeOutrosProcessosDesc === '' ? undefined : podeOutrosProcessosDesc,
      necessitaMudancaSg: necessitaMudancaSg ?? undefined,
    };
  }

  function aoEnviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    setErro(null);

    const analise = criarConclusaoTratamentoSchema(hojeIso).safeParse(montarEntrada());
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setModalAberto(true);
  }

  async function aoConfirmarAssinatura(senha: string): Promise<void> {
    const resultado = await concluirTratamentoRac({
      racId,
      causaRaiz,
      acoesCorretivas: corretivas,
      // Já garantidos não-nulos pela validação de `aoEnviar`.
      atualizarRiscos: atualizarRiscos === true,
      podeOutrosProcessos: podeOutrosProcessos === true,
      podeOutrosProcessosDesc:
        podeOutrosProcessosDesc === '' ? undefined : podeOutrosProcessosDesc,
      necessitaMudancaSg: necessitaMudancaSg === true,
      senha,
    });

    if (!resultado.ok) throw new Error(resultado.mensagem);

    router.push(`/rac/${racId}`);
    router.refresh();
  }

  return (
    <>
      <form onSubmit={aoEnviar} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Etapa 2 — Conclusão do tratamento</CardTitle>
            <CardDescription>
              Determine a causa raiz e proponha as ações corretivas. Ao final, você
              assina.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="causaRaiz">
                Causa raiz (campo 5) <span aria-hidden="true">*</span>
              </Label>
              <Textarea
                id="causaRaiz"
                rows={4}
                value={causaRaiz}
                onChange={(evento) => setCausaRaiz(evento.target.value)}
              />
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">
                Ações corretivas (campo 6) <span aria-hidden="true">*</span>
              </legend>
              {corretivas.map((linha, indice) => (
                <div key={indice} className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor={`corr-descricao-${indice}`}>Descrição</Label>
                    <Textarea
                      id={`corr-descricao-${indice}`}
                      rows={2}
                      value={linha.descricao}
                      onChange={(evento) =>
                        atualizarCorretiva(indice, 'descricao', evento.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`corr-resp-${indice}`}>Responsável</Label>
                    <select
                      id={`corr-resp-${indice}`}
                      className={CLASSES_SELECT}
                      value={linha.responsavelId}
                      onChange={(evento) =>
                        atualizarCorretiva(indice, 'responsavelId', evento.target.value)
                      }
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
                    <Label htmlFor={`corr-setor-${indice}`}>Setor</Label>
                    <select
                      id={`corr-setor-${indice}`}
                      className={CLASSES_SELECT}
                      value={linha.setorId}
                      onChange={(evento) =>
                        atualizarCorretiva(indice, 'setorId', evento.target.value)
                      }
                    >
                      <option value="">Selecione…</option>
                      {setores.map((setor) => (
                        <option key={setor.id} value={setor.id}>
                          {setor.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`corr-prazo-${indice}`}>Prazo</Label>
                    <Input
                      id={`corr-prazo-${indice}`}
                      type="date"
                      value={linha.prazo}
                      onChange={(evento) =>
                        atualizarCorretiva(indice, 'prazo', evento.target.value)
                      }
                    />
                  </div>
                  {corretivas.length > 1 && (
                    <div className="sm:col-span-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setCorretivas((atual) => atual.filter((_, i) => i !== indice))
                        }
                      >
                        Remover ação
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCorretivas((atual) => [...atual, { ...LINHA_VAZIA }])}
              >
                Adicionar ação corretiva
              </Button>
            </fieldset>

            <fieldset className="space-y-4">
              <legend className="text-sm font-medium">Desdobramentos ISO (campos 7, 8, 9)</legend>

              <div className="space-y-1">
                <p className="text-sm">
                  Precisa atualizar Riscos e Oportunidades? <span aria-hidden="true">*</span>
                </p>
                <SimNao nome="atualizarRiscos" valor={atualizarRiscos} onChange={setAtualizarRiscos} />
              </div>

              <div className="space-y-1">
                <p className="text-sm">
                  Pode ocorrer em outros processos? <span aria-hidden="true">*</span>
                </p>
                <SimNao
                  nome="podeOutrosProcessos"
                  valor={podeOutrosProcessos}
                  onChange={setPodeOutrosProcessos}
                />
                {podeOutrosProcessos === true && (
                  <div className="space-y-1 pt-2">
                    <Label htmlFor="podeOutrosProcessosDesc">
                      Onde mais pode ocorrer <span aria-hidden="true">*</span>
                    </Label>
                    <Textarea
                      id="podeOutrosProcessosDesc"
                      rows={3}
                      value={podeOutrosProcessosDesc}
                      onChange={(evento) => setPodeOutrosProcessosDesc(evento.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <p className="text-sm">
                  Necessita mudança no Sistema de Gestão? <span aria-hidden="true">*</span>
                </p>
                <SimNao
                  nome="necessitaMudancaSg"
                  valor={necessitaMudancaSg}
                  onChange={setNecessitaMudancaSg}
                />
              </div>
            </fieldset>

            {erro !== null && (
              <p role="alert" className="text-destructive text-sm">
                {erro}
              </p>
            )}

            <div className="flex justify-end">
              <Button type="submit">Revisar e assinar</Button>
            </div>
          </CardContent>
        </Card>
      </form>

      <ModalAssinatura
        aberto={modalAberto}
        onAbertoChange={setModalAberto}
        descricao="Confirme sua senha para assinar a conclusão do tratamento. O RAC segue para a verificação."
        rotuloConfirmar="Assinar e concluir"
        onConfirmar={aoConfirmarAssinatura}
      />
    </>
  );
}
