'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import {
  Disposicao,
  MAX_JUSTIFICATIVA_CORRECAO,
  TipoNaoConformidade,
  criarCorrecaoSchema,
  exigeDisposicaoOutro,
  exigeTerceiroEnvolvido,
  type CampoCorrigivel,
} from '@rnc/core';

import { corrigirRnc } from '@/app/actions/correcao';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DISPOSICOES_SELECIONAVEIS, rotuloDisposicao } from '@/lib/disposicoes-rnc';
import { TIPOS_SELECIONAVEIS, rotuloTipo } from '@/lib/tipos-rnc';

/**
 * Formulário da correção pós-assinatura (escopo §3 e §6) — E8 · T8.3.
 *
 * Valida com o MESMO schema que a action revalida (`criarCorrecaoSchema`) e
 * decide os campos condicionais com as MESMAS funções que o schema usa para
 * exigi-los (`exigeTerceiroEnvolvido`, `exigeDisposicaoOutro`) — duplicar a
 * condicional produziria campo obrigatório invisível, que é o defeito clássico
 * deste par (E4, E6 e E7 já o evitam do mesmo jeito).
 *
 * **Só aparece o que a RNC aceita corrigir.** A lista vem de
 * `camposCorrigiveis`, calculada no servidor pelo critério da **assinatura**:
 * seção não assinada não tem o que corrigir — isso é o fluxo normal, e quem a
 * preenche é quem a assina (§4).
 *
 * **Duas etapas, e nenhuma delas é assinatura:**
 *
 * 1. validar (nada é enviado);
 * 2. `Dialog` de confirmação, que diz por extenso que a correção fica registrada
 *    no histórico com o valor anterior e o novo — e então a action.
 *
 * §4 lista TRÊS assinaturas: abertura, tratativa e verificação. Corrigir não é
 * nenhuma delas; é ato administrativo do RGQ, como o cancelamento (E7). O que o
 * protege é a **justificativa obrigatória** (§6) mais esta confirmação. Registrar
 * isso aqui evita que uma revisão futura "conserte" a ausência do
 * `ModalAssinatura` — ou remova a justificativa por achá-la redundante.
 *
 * Só os campos **efetivamente alterados** viajam: a action recusa correção sem
 * mudança nenhuma, e mandar o documento inteiro encheria a comparação de ruído.
 */

/** Os valores atuais do documento, como a tela os edita (datas em ISO). */
export type ValoresCorrecao = {
  dataOcorrido: string;
  tipos: readonly TipoNaoConformidade[];
  terceiroEnvolvido: string;
  descricao: string;
  disposicoes: readonly Disposicao[];
  disposicaoOutro: string;
  descricaoDisposicao: string;
  dataResolucao: string;
  dataReinspecao: string;
  observacoes: string;
};

/** `true` quando as duas listas têm os mesmos membros — marcação é conjunto. */
function mesmoConjunto(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item) => b.includes(item));
}

export function FormCorrecao({
  rncId,
  hojeIso,
  corrigiveis,
  valores,
}: {
  rncId: string;
  hojeIso: string;
  corrigiveis: readonly CampoCorrigivel[];
  valores: ValoresCorrecao;
}) {
  const router = useRouter();

  const [justificativa, setJustificativa] = useState('');
  const [dataOcorrido, setDataOcorrido] = useState(valores.dataOcorrido);
  const [tipos, setTipos] = useState<TipoNaoConformidade[]>([...valores.tipos]);
  const [terceiroEnvolvido, setTerceiroEnvolvido] = useState(valores.terceiroEnvolvido);
  const [descricao, setDescricao] = useState(valores.descricao);
  const [disposicoes, setDisposicoes] = useState<Disposicao[]>([...valores.disposicoes]);
  const [disposicaoOutro, setDisposicaoOutro] = useState(valores.disposicaoOutro);
  const [descricaoDisposicao, setDescricaoDisposicao] = useState(
    valores.descricaoDisposicao,
  );
  const [dataResolucao, setDataResolucao] = useState(valores.dataResolucao);
  const [dataReinspecao, setDataReinspecao] = useState(valores.dataReinspecao);
  const [observacoes, setObservacoes] = useState(valores.observacoes);

  const [erro, setErro] = useState<string | null>(null);
  const [confirmacaoAberta, setConfirmacaoAberta] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const mostra = (campo: CampoCorrigivel) => corrigiveis.includes(campo);
  const temSecao1 = mostra('descricao');
  const temSecao2 = mostra('descricaoDisposicao');
  const temSecao3 = mostra('dataReinspecao');

  function alternar<T extends string>(lista: T[], valor: T): T[] {
    return lista.includes(valor)
      ? lista.filter((item) => item !== valor)
      : [...lista, valor];
  }

  /**
   * Só o que **mudou**, na forma que o schema espera.
   *
   * Campo inalterado fica de fora: a action recusa correção sem mudança nenhuma,
   * e mandar o documento inteiro faria a comparação do servidor trabalhar por
   * onze campos para achar um.
   */
  function montarEntrada(): Record<string, unknown> {
    const entrada: Record<string, unknown> = { rncId, justificativa };

    if (mostra('dataOcorrido') && dataOcorrido !== valores.dataOcorrido) {
      entrada.dataOcorrido = dataOcorrido;
    }
    if (mostra('tipos') && !mesmoConjunto(tipos, valores.tipos)) {
      entrada.tipos = tipos;
    }
    if (mostra('terceiroEnvolvido') && terceiroEnvolvido !== valores.terceiroEnvolvido) {
      entrada.terceiroEnvolvido = terceiroEnvolvido;
    }
    if (mostra('descricao') && descricao !== valores.descricao) {
      entrada.descricao = descricao;
    }

    if (mostra('disposicoes') && !mesmoConjunto(disposicoes, valores.disposicoes)) {
      entrada.disposicoes = disposicoes;
    }
    if (mostra('disposicaoOutro') && disposicaoOutro !== valores.disposicaoOutro) {
      entrada.disposicaoOutro = disposicaoOutro;
    }
    if (
      mostra('descricaoDisposicao') &&
      descricaoDisposicao !== valores.descricaoDisposicao
    ) {
      entrada.descricaoDisposicao = descricaoDisposicao;
    }
    if (mostra('dataResolucao') && dataResolucao !== valores.dataResolucao) {
      entrada.dataResolucao = dataResolucao;
    }

    if (mostra('dataReinspecao') && dataReinspecao !== valores.dataReinspecao) {
      entrada.dataReinspecao = dataReinspecao;
    }
    if (mostra('observacoes') && observacoes !== valores.observacoes) {
      entrada.observacoes = observacoes;
    }

    return entrada;
  }

  /** Valida e abre a CONFIRMAÇÃO — nada é enviado ainda. */
  function aoEnviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    setErro(null);

    const entrada = montarEntrada();

    // Além do `rncId` e da justificativa, precisa haver ao menos um campo.
    if (Object.keys(entrada).length <= 2) {
      setErro('Altere ao menos um campo antes de registrar a correção.');
      return;
    }

    const analise = criarCorrecaoSchema(hojeIso).safeParse(entrada);
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setConfirmacaoAberta(true);
  }

  async function aoConfirmar(): Promise<void> {
    setErro(null);
    setEnviando(true);

    try {
      const resultado = await corrigirRnc(
        montarEntrada() as Parameters<typeof corrigirRnc>[0],
      );

      if (!resultado.ok) {
        setConfirmacaoAberta(false);
        setErro(resultado.mensagem);
        return;
      }

      setConfirmacaoAberta(false);
      // O detalhe passa a mostrar a marca de "corrigido" no campo e o item novo
      // no histórico — os dois derivam do log que a action acabou de gravar.
      router.push(`/rnc/${rncId}`);
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <form onSubmit={aoEnviar} noValidate className="space-y-4">
        {temSecao1 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1. Identificação e emitente</CardTitle>
              <CardDescription>
                Conteúdo assinado pelo emitente (§5.4).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {mostra('dataOcorrido') && (
                <div className="space-y-2">
                  <Label htmlFor="dataOcorrido">Data do ocorrido</Label>
                  <Input
                    id="dataOcorrido"
                    type="date"
                    max={hojeIso}
                    value={dataOcorrido}
                    onChange={(evento) => setDataOcorrido(evento.target.value)}
                    disabled={enviando}
                  />
                </div>
              )}

              {mostra('tipos') && (
                <fieldset className="space-y-2 sm:col-span-2">
                  <legend className="text-sm font-medium">
                    Não conformidade identificada
                  </legend>
                  <div className="flex flex-wrap gap-4">
                    {TIPOS_SELECIONAVEIS.map((tipo) => (
                      <label key={tipo} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={tipos.includes(tipo)}
                          onChange={() => setTipos(alternar(tipos, tipo))}
                          disabled={enviando}
                        />
                        {rotuloTipo(tipo)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {/* A condicional é a MESMA do schema — ver nota do módulo. */}
              {mostra('terceiroEnvolvido') && exigeTerceiroEnvolvido(tipos) && (
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="terceiroEnvolvido">
                    Cliente / fornecedor envolvido <span aria-hidden="true">*</span>
                  </Label>
                  <Input
                    id="terceiroEnvolvido"
                    value={terceiroEnvolvido}
                    onChange={(evento) => setTerceiroEnvolvido(evento.target.value)}
                    disabled={enviando}
                  />
                </div>
              )}

              {mostra('descricao') && (
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="descricao">Descrição detalhada</Label>
                  <Textarea
                    id="descricao"
                    rows={5}
                    value={descricao}
                    onChange={(evento) => setDescricao(evento.target.value)}
                    disabled={enviando}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {temSecao2 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">2. Tratativa</CardTitle>
              <CardDescription>
                Conteúdo assinado pelo responsável designado (§5.6).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {mostra('disposicoes') && (
                <fieldset className="space-y-2 sm:col-span-2">
                  <legend className="text-sm font-medium">Disposição</legend>
                  <div className="flex flex-wrap gap-4">
                    {DISPOSICOES_SELECIONAVEIS.map((disposicao) => (
                      <label
                        key={disposicao}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={disposicoes.includes(disposicao)}
                          onChange={() =>
                            setDisposicoes(alternar(disposicoes, disposicao))
                          }
                          disabled={enviando}
                        />
                        {rotuloDisposicao(disposicao)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {mostra('disposicaoOutro') && exigeDisposicaoOutro(disposicoes) && (
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="disposicaoOutro">
                    Outra disposição <span aria-hidden="true">*</span>
                  </Label>
                  <Input
                    id="disposicaoOutro"
                    value={disposicaoOutro}
                    onChange={(evento) => setDisposicaoOutro(evento.target.value)}
                    disabled={enviando}
                  />
                </div>
              )}

              {mostra('descricaoDisposicao') && (
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="descricaoDisposicao">
                    Descrição detalhada da disposição
                  </Label>
                  <Textarea
                    id="descricaoDisposicao"
                    rows={5}
                    value={descricaoDisposicao}
                    onChange={(evento) => setDescricaoDisposicao(evento.target.value)}
                    disabled={enviando}
                  />
                </div>
              )}

              {mostra('dataResolucao') && (
                <div className="space-y-2">
                  <Label htmlFor="dataResolucao">Data da resolução</Label>
                  <Input
                    id="dataResolucao"
                    type="date"
                    max={hojeIso}
                    value={dataResolucao}
                    onChange={(evento) => setDataResolucao(evento.target.value)}
                    disabled={enviando}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {temSecao3 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">3. Verificação da eficácia</CardTitle>
              <CardDescription>
                Conteúdo assinado pela Gestão da Qualidade (§5.7). A resposta de
                &quot;a solução foi adequada?&quot; não é corrigível: mudá-la
                trocaria o desfecho encerrado, e não há reabertura.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="dataReinspecao">Data da reinspeção</Label>
                <Input
                  id="dataReinspecao"
                  type="date"
                  max={hojeIso}
                  value={dataReinspecao}
                  onChange={(evento) => setDataReinspecao(evento.target.value)}
                  disabled={enviando}
                />
              </div>

              {/* §8 (T11.3): `numeroRacLegado` não é mais corrigível — é
                  somente-leitura legado. Saiu do formulário de correção. */}
              {mostra('observacoes') && (
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="observacoes">Observações</Label>
                  <Textarea
                    id="observacoes"
                    rows={4}
                    value={observacoes}
                    onChange={(evento) => setObservacoes(evento.target.value)}
                    disabled={enviando}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Justificativa da correção</CardTitle>
            <CardDescription>
              Obrigatória (§6). É ela que explica, no histórico, por que um
              documento assinado foi alterado.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Label htmlFor="justificativa">
              Justificativa <span aria-hidden="true">*</span>
            </Label>
            <Textarea
              id="justificativa"
              rows={3}
              maxLength={MAX_JUSTIFICATIVA_CORRECAO}
              value={justificativa}
              onChange={(evento) => setJustificativa(evento.target.value)}
              disabled={enviando}
            />
          </CardContent>
        </Card>

        {erro !== null && (
          <p role="alert" className="text-destructive text-sm">
            {erro}
          </p>
        )}

        <div className="flex justify-end">
          <Button type="submit" disabled={enviando}>
            Registrar correção
          </Button>
        </div>
      </form>

      <Dialog open={confirmacaoAberta} onOpenChange={setConfirmacaoAberta}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar a correção?</DialogTitle>
            <DialogDescription>
              A correção fica registrada no histórico desta RNC, com o valor
              anterior, o valor novo, a justificativa e o seu nome. O registro não
              pode ser apagado.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmacaoAberta(false)}
              disabled={enviando}
            >
              Voltar
            </Button>
            <Button type="button" onClick={aoConfirmar} disabled={enviando}>
              {enviando ? 'Registrando…' : 'Confirmar correção'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
