'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { criarVerificacaoSchema } from '@rnc/core';

import { registrarVerificacao } from '@/app/actions/encerramento';
import { ModalAssinatura } from '@/components/rnc/modal-assinatura';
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

/**
 * Formulário da verificação da eficácia (escopo §5.7) — E7 · T7.1 e T7.2.
 *
 * Valida com o MESMO schema que a action revalida (`criarVerificacaoSchema`).
 *
 * **§8 (T11.3): o "Não" deixou de pedir um número digitado.** Ao reprovar, o RNC
 * encerra ineficaz direto; abrir/vincular um RAC é oferecido depois, no detalhe
 * ("Abrir ação corretiva (RAC)"). O campo de "Nº da RAC" saiu daqui — o vínculo é
 * real (`Rac.rncOrigemId`).
 *
 * **O fluxo tem três etapas, e a do meio é o que §5.7 pede:**
 *
 * 1. validar (nada é enviado, nada é assinado);
 * 2. **confirmação de irreversibilidade** — um `Dialog` que diz, por extenso, em
 *    que estado a RNC vai ficar e que não há reabertura;
 * 3. `ModalAssinatura`, o ponto único de reconfirmação de senha (§4), e só então
 *    a action.
 *
 * **Por que a confirmação é etapa própria, e não um aviso dentro do
 * `ModalAssinatura`** (decisão 6 do plano): o modal é **compartilhado** por
 * E4/E6/E7. Acrescentar nele um "li e entendi" vazaria a irreversibilidade da
 * verificação para a abertura e para a tratativa, que não são irreversíveis.
 *
 * Mesmas convenções dos formulários de E4/E6: `<input type="date">` com `max`
 * (conveniência de tela — o servidor revalida, porque `max` não impede envio
 * programático), rádio nativo para o Sim/Não, `Textarea` para o texto longo.
 *
 * Sucesso navega para o detalhe, onde a faixa de encerramento passa a mostrar o
 * desfecho — e o nº da RAC em destaque, quando ineficaz.
 */
export function FormVerificacao({
  rncId,
  rgq,
  hojeIso,
}: {
  rncId: string;
  rgq: string;
  hojeIso: string;
}) {
  const router = useRouter();

  const [dataReinspecao, setDataReinspecao] = useState(hojeIso);
  // `null` = ainda não respondeu — força uma escolha consciente do desfecho.
  const [solucaoAdequada, setSolucaoAdequada] = useState<boolean | null>(null);
  const [observacoes, setObservacoes] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [confirmacaoAberta, setConfirmacaoAberta] = useState(false);
  const [modalAberto, setModalAberto] = useState(false);

  /** Entrada como o schema a espera (sem a senha, que só o modal coleta). */
  function montarEntrada() {
    return {
      dataReinspecao,
      solucaoAdequada: solucaoAdequada ?? undefined,
      observacoes: observacoes === '' ? undefined : observacoes,
    };
  }

  /** Valida e abre a CONFIRMAÇÃO — nada é enviado nem assinado ainda. */
  function aoEnviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    setErro(null);

    if (solucaoAdequada === null) {
      setErro('Informe se a solução foi adequada.');
      return;
    }

    const analise = criarVerificacaoSchema(hojeIso).safeParse(montarEntrada());
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setConfirmacaoAberta(true);
  }

  /** Da confirmação para a assinatura — o passo que efetivamente envia. */
  function aoConfirmarIrreversibilidade(): void {
    setConfirmacaoAberta(false);
    setModalAberto(true);
  }

  /**
   * Confirmação do modal de assinatura.
   *
   * **Lança** quando a action recusa: é o contrato do `ModalAssinatura`, que
   * mostra a mensagem dentro dele. A action devolve a mensagem como dado (e não
   * lança) porque o Next redige erros de server action em produção — quem
   * transforma dado em exceção é este ponto, já no cliente.
   */
  async function aoConfirmarAssinatura(senha: string): Promise<void> {
    const entrada = montarEntrada();

    const resultado = await registrarVerificacao({
      rncId,
      dataReinspecao: entrada.dataReinspecao,
      // Já garantido não-nulo pela validação de `aoEnviar`.
      solucaoAdequada: solucaoAdequada === true,
      observacoes: entrada.observacoes,
      senha,
    });

    if (!resultado.ok) {
      throw new Error(resultado.mensagem);
    }

    router.push(`/rnc/${rncId}`);
    router.refresh();
  }

  /** O que a confirmação anuncia, em português e não em nome de enum. */
  const desfecho =
    solucaoAdequada === true
      ? 'encerrada como EFICAZ'
      : 'encerrada como INEFICAZ';

  return (
    <>
      <form onSubmit={aoEnviar} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Verificação da eficácia</CardTitle>
            <CardDescription>
              Exclusiva da Gestão da Qualidade. Campos marcados com{' '}
              <span aria-hidden="true">*</span> são obrigatórios.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <p className="text-muted-foreground text-xs font-medium">
                  Responsável pela Gestão da Qualidade
                </p>
                {/* §5.7: usuário logado, somente leitura. Quem grava é a action,
                    a partir da sessão — este campo é exibição. */}
                <p className="text-sm">{rgq}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="dataReinspecao">
                  Data da reinspeção <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="dataReinspecao"
                  type="date"
                  value={dataReinspecao}
                  max={hojeIso}
                  onChange={(evento) => setDataReinspecao(evento.target.value)}
                  required
                />
                <p className="text-muted-foreground text-xs">
                  Não pode ser futura — você assina que a reinspeção já aconteceu.
                </p>
              </div>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">
                A solução foi adequada? <span aria-hidden="true">*</span>
              </legend>

              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  { valor: true, rotulo: 'Sim — encerrar como eficaz' },
                  { valor: false, rotulo: 'Não — encerrar como ineficaz' },
                ].map((opcao) => (
                  <label
                    key={String(opcao.valor)}
                    className="hover:bg-accent flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm"
                  >
                    <input
                      type="radio"
                      name="solucaoAdequada"
                      className="accent-primary size-4"
                      checked={solucaoAdequada === opcao.valor}
                      onChange={() => setSolucaoAdequada(opcao.valor)}
                    />
                    {opcao.rotulo}
                  </label>
                ))}
              </div>
            </fieldset>

            {/*
              §8 (T11.3): o "Não" não pede mais um número digitado. Ao encerrar
              ineficaz, o detalhe passa a oferecer "Abrir ação corretiva (RAC)",
              que cria o vínculo real. Aqui a reprovação segue direto para a
              confirmação.
            */}
            {solucaoAdequada === false && (
              <p className="text-muted-foreground rounded-md border border-dashed p-3 text-xs">
                Ao encerrar como ineficaz, você poderá <strong>abrir uma ação
                corretiva (RAC)</strong> vinculada a este RNC na tela de detalhe.
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="observacoes">Observações</Label>
              <Textarea
                id="observacoes"
                value={observacoes}
                onChange={(evento) => setObservacoes(evento.target.value)}
                rows={5}
                placeholder="O que foi reinspecionado e com que resultado."
              />
            </div>

            {erro !== null && (
              <p role="alert" className="text-destructive text-sm">
                {erro}
              </p>
            )}

            <div className="flex justify-end">
              <Button type="submit">Encerrar RNC</Button>
            </div>
          </CardContent>
        </Card>
      </form>

      {/*
        Etapa 2 — a confirmação que §5.7 pede ("tela de confirmação antes do
        envio deixa claro que a ação é final"). Separada do ModalAssinatura de
        propósito: ele é compartilhado com a abertura e a tratativa, que não são
        irreversíveis. Ver nota do módulo.
      */}
      <Dialog open={confirmacaoAberta} onOpenChange={setConfirmacaoAberta}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Esta ação é final</DialogTitle>
            <DialogDescription>
              A RNC será {desfecho}. Depois disso o documento fica fechado:{' '}
              <strong>não existe reabertura</strong> e nenhum campo poderá ser
              editado.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmacaoAberta(false)}
            >
              Revisar
            </Button>
            <Button type="button" onClick={aoConfirmarIrreversibilidade}>
              Entendi, prosseguir para a assinatura
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Etapa 3 — a terceira e última assinatura do fluxo (§4). */}
      <ModalAssinatura
        aberto={modalAberto}
        onAbertoChange={setModalAberto}
        descricao="Confirme sua senha para assinar a verificação da eficácia. A RNC será encerrada."
        rotuloConfirmar="Assinar e encerrar"
        onConfirmar={aoConfirmarAssinatura}
      />
    </>
  );
}
