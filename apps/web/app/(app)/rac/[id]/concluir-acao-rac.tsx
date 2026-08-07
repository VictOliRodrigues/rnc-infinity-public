'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { concluirAcaoRac } from '@/app/actions/plano-rac';
import { Button } from '@/components/ui/button';

/**
 * Botão "Concluir" de uma linha do plano de ação (§7.4) — E12 · T12.1.
 *
 * Aparece só na linha cujo responsável é a pessoa logada, e só enquanto o RAC está
 * em tratamento (quem decide isso é o Server Component `SecoesRac`). Marca a ação
 * como concluída — **sem assinatura** — e recarrega a rota para trocar o status da
 * linha e limpar o sino.
 *
 * A guarda fina (a linha exata, do dono, não concluída, RAC em tratamento) fica no
 * `where` do `@rnc/db`: uma recusa aqui vira mensagem, não erro.
 */
export function ConcluirAcaoBotao({ racId, racAcaoId }: { racId: string; racAcaoId: string }) {
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function aoConcluir(): Promise<void> {
    setErro(null);
    setEnviando(true);
    try {
      const resultado = await concluirAcaoRac({ racId, racAcaoId });
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="outline" onClick={aoConcluir} disabled={enviando}>
        {enviando ? 'Concluindo…' : 'Concluir'}
      </Button>
      {erro !== null && (
        <span role="alert" className="text-destructive text-xs">
          {erro}
        </span>
      )}
    </div>
  );
}
