'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { criarVerificacaoRacSchema } from '@rnc/core';

import { verificarRac } from '@/app/actions/verificacao-rac';
import { ModalAssinatura } from '@/components/rnc/modal-assinatura';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

/**
 * Formulário da verificação da eficácia do RAC (§7.3, campo 10) — E12 · T12.2.
 *
 * Valida com o MESMO schema que a action revalida (`criarVerificacaoRacSchema`).
 *
 * **Três etapas, como a verificação do RNC:**
 *
 * 1. validar (nada é enviado, nada é assinado);
 * 2. **confirmação de irreversibilidade** — um `Dialog` que diz, por extenso, em
 *    que estado o RAC vai ficar e que não há reabertura;
 * 3. `ModalAssinatura`, o ponto único de reconfirmação de senha (§4), e só então
 *    a action.
 *
 * A confirmação é etapa própria (não um aviso dentro do `ModalAssinatura`, que é
 * compartilhado) — mesma razão do RNC.
 *
 * **"Eficaz = Não"** encerra ineficaz e o detalhe passa a oferecer "Abrir Nova
 * Ação" (o RGQ pode abrir na hora ou depois, §7.3): a reprovação não reabre,
 * encadeia.
 */
export function FormVerificacaoRac({ racId, rgq }: { racId: string; rgq: string }) {
  const router = useRouter();

  // `null` = ainda não respondeu — força uma escolha consciente.
  const [implementado, setImplementado] = useState<boolean | null>(null);
  const [eficaz, setEficaz] = useState<boolean | null>(null);
  const [observacoes, setObservacoes] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [confirmacaoAberta, setConfirmacaoAberta] = useState(false);
  const [modalAberto, setModalAberto] = useState(false);

  function montarEntrada() {
    return {
      implementado: implementado ?? undefined,
      eficaz: eficaz ?? undefined,
      observacoes: observacoes === '' ? undefined : observacoes,
    };
  }

  function aoEnviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    setErro(null);

    if (implementado === null || eficaz === null) {
      setErro('Responda à implementação e à eficácia.');
      return;
    }

    // O `hojeIso` do schema é decorativo (campo 10 não tem data); qualquer valor
    // válido serve para o `safeParse`.
    const analise = criarVerificacaoRacSchema('2000-01-01').safeParse(montarEntrada());
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setConfirmacaoAberta(true);
  }

  function aoConfirmarIrreversibilidade(): void {
    setConfirmacaoAberta(false);
    setModalAberto(true);
  }

  async function aoConfirmarAssinatura(senha: string): Promise<void> {
    const entrada = montarEntrada();

    const resultado = await verificarRac({
      racId,
      // Garantidos não-nulos pela validação de `aoEnviar`.
      implementado: implementado === true,
      eficaz: eficaz === true,
      observacoes: entrada.observacoes,
      senha,
    });

    if (!resultado.ok) {
      throw new Error(resultado.mensagem);
    }

    router.push(`/rac/${racId}`);
    router.refresh();
  }

  const desfecho = eficaz === true ? 'encerrado como EFICAZ' : 'encerrado como INEFICAZ';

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
            <div className="space-y-1">
              <p className="text-muted-foreground text-xs font-medium">
                Responsável pela Gestão da Qualidade
              </p>
              {/* §7.3: usuário logado, somente leitura. Quem grava é a action. */}
              <p className="text-sm">{rgq}</p>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">
                A ação foi implementada? <span aria-hidden="true">*</span>
              </legend>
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
                      name="implementado"
                      className="accent-primary size-4"
                      checked={implementado === opcao.valor}
                      onChange={() => setImplementado(opcao.valor)}
                    />
                    {opcao.rotulo}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">
                A ação foi eficaz? <span aria-hidden="true">*</span>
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
                      name="eficaz"
                      className="accent-primary size-4"
                      checked={eficaz === opcao.valor}
                      onChange={() => setEficaz(opcao.valor)}
                    />
                    {opcao.rotulo}
                  </label>
                ))}
              </div>
            </fieldset>

            {eficaz === false && (
              <p className="text-muted-foreground rounded-md border border-dashed p-3 text-xs">
                Ao encerrar como ineficaz, você poderá <strong>abrir uma Nova Ação</strong> (um novo
                RAC vinculado a este) na tela de detalhe. A reprovação não reabre — encadeia.
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="observacoes">Observações</Label>
              <Textarea
                id="observacoes"
                value={observacoes}
                onChange={(evento) => setObservacoes(evento.target.value)}
                rows={5}
                placeholder="O que foi verificado e com que resultado."
              />
            </div>

            {erro !== null && (
              <p role="alert" className="text-destructive text-sm">
                {erro}
              </p>
            )}

            <div className="flex justify-end">
              <Button type="submit">Encerrar RAC</Button>
            </div>
          </CardContent>
        </Card>
      </form>

      <Dialog open={confirmacaoAberta} onOpenChange={setConfirmacaoAberta}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Esta ação é final</DialogTitle>
            <DialogDescription>
              O RAC será {desfecho}. Depois disso o documento fica fechado:{' '}
              <strong>não existe reabertura</strong> e nenhum campo poderá ser editado.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmacaoAberta(false)}>
              Revisar
            </Button>
            <Button type="button" onClick={aoConfirmarIrreversibilidade}>
              Entendi, prosseguir para a assinatura
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ModalAssinatura
        aberto={modalAberto}
        onAbertoChange={setModalAberto}
        descricao="Confirme sua senha para assinar a verificação. O RAC será encerrado."
        rotuloConfirmar="Assinar e encerrar"
        onConfirmar={aoConfirmarAssinatura}
      />
    </>
  );
}
