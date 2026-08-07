'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { MAX_JUSTIFICATIVA_CANCELAMENTO_RAC, cancelamentoRacSchema } from '@rnc/core';

import { cancelarRac } from '@/app/actions/verificacao-rac';
import { Button } from '@/components/ui/button';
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
 * Modal de cancelamento do RAC (§9 do módulo) — E12 · T12.2. Espelha
 * `cancelamento.tsx` do RNC.
 *
 * **Não pede senha** (§9: justificativa, não assinatura). O que o protege é a
 * justificativa obrigatória mais a frase de irreversibilidade — e a action
 * revalida os dois no servidor. Mora num arquivo próprio (não em `acoes-rac.tsx`)
 * porque é um `Dialog` destrutivo com regra própria.
 *
 * Valida com o MESMO schema que a action revalida (`cancelamentoRacSchema`).
 */
export function ModalCancelamentoRac({
  racId,
  rotulo,
}: {
  racId: string;
  /** Texto do botão — vem de `rotuloAcaoRac(CANCELAR)`, a fonte única do rótulo. */
  rotulo: string;
}) {
  const router = useRouter();

  const [aberto, setAberto] = useState(false);
  const [justificativa, setJustificativa] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  function abrir(): void {
    setJustificativa('');
    setErro(null);
    setAberto(true);
  }

  async function aoSubmeter(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    setErro(null);

    const analise = cancelamentoRacSchema.safeParse({ racId, justificativa });
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setEnviando(true);
    try {
      const resultado = await cancelarRac({
        racId,
        justificativa: analise.data.justificativa,
      });

      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }

      setAberto(false);
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="text-destructive hover:text-destructive"
        onClick={abrir}
      >
        {rotulo}
      </Button>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <form onSubmit={aoSubmeter} noValidate>
            <DialogHeader>
              <DialogTitle>Cancelar este RAC</DialogTitle>
              <DialogDescription>
                O cancelamento é <strong>definitivo</strong>: o RAC fica fechado, sai das pendências
                e <strong>não pode ser reaberto</strong>. A justificativa fica registrada no
                documento.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 py-4">
              <Label htmlFor="justificativa-rac">
                Justificativa <span aria-hidden="true">*</span>
              </Label>
              <Textarea
                id="justificativa-rac"
                value={justificativa}
                onChange={(evento) => setJustificativa(evento.target.value)}
                rows={4}
                maxLength={MAX_JUSTIFICATIVA_CANCELAMENTO_RAC}
                placeholder="Ex.: aberto em duplicidade do RAC 0012/2026."
                required
                disabled={enviando}
              />

              {erro !== null && (
                <p role="alert" className="text-destructive text-sm">
                  {erro}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAberto(false)}
                disabled={enviando}
              >
                Voltar
              </Button>
              <Button type="submit" variant="destructive" disabled={enviando}>
                {enviando ? 'Cancelando…' : 'Cancelar RAC'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
