'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { MAX_JUSTIFICATIVA_CANCELAMENTO, cancelamentoSchema } from '@rnc/core';

import { cancelarRnc } from '@/app/actions/encerramento';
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
 * Modal de cancelamento (escopo §6) — E7 · T7.3.
 *
 * A outra saída do ciclo, e a única que não é uma etapa do FOR 004: cancelar não
 * preenche seção nenhuma, encerra o documento por fora do fluxo.
 *
 * **Não pede senha** (decisão 5 do plano). §4 lista **três** assinaturas —
 * abertura, tratativa e verificação. O cancelamento é ato administrativo do RGQ,
 * como a designação (§5.5, "modal simples"). O que o protege é a **justificativa
 * obrigatória** (§6) mais a frase de irreversibilidade — e a action revalida os
 * dois no servidor.
 *
 * **Mora num arquivo próprio**, e não dentro de `acoes.tsx` como o modal de
 * designação: aquele é o único consumidor do painel, este é um `Dialog`
 * destrutivo com regra própria (validação, confirmação, mensagem) que já nasce
 * do tamanho de um componente. Manter os dois juntos faria `acoes.tsx` carregar
 * duas máquinas de estado de formulário sem relação entre si.
 *
 * Valida com o MESMO schema que a action revalida (`cancelamentoSchema`), como
 * todos os formulários do sistema.
 */
export function ModalCancelamento({
  rncId,
  rotulo,
}: {
  rncId: string;
  /** Texto do botão — vem de `rotuloAcao(CANCELAR)`, a fonte única do rótulo. */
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

    // Valida antes de chamar: a mensagem do campo aparece sem ida ao servidor, e
    // é a MESMA que a action devolveria.
    const analise = cancelamentoSchema.safeParse({ rncId, justificativa });
    if (!analise.success) {
      setErro(analise.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }

    setEnviando(true);
    try {
      const resultado = await cancelarRnc({
        rncId,
        justificativa: analise.data.justificativa,
      });

      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }

      setAberto(false);
      // A lista, o sino de pendências e a faixa de encerramento do detalhe mudam
      // — o `revalidatePath` da action limpa o cache do servidor; o refresh
      // recarrega esta rota com o dado novo.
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
              <DialogTitle>Cancelar esta RNC</DialogTitle>
              <DialogDescription>
                O cancelamento é <strong>definitivo</strong>: a RNC fica fechada,
                sai das pendências e <strong>não pode ser reaberta</strong>. A
                justificativa fica registrada no documento.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 py-4">
              <Label htmlFor="justificativa">
                Justificativa <span aria-hidden="true">*</span>
              </Label>
              <Textarea
                id="justificativa"
                value={justificativa}
                onChange={(evento) => setJustificativa(evento.target.value)}
                rows={4}
                maxLength={MAX_JUSTIFICATIVA_CANCELAMENTO}
                placeholder="Ex.: aberta em duplicidade da 0012/2026."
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
                {enviando ? 'Cancelando…' : 'Cancelar RNC'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
