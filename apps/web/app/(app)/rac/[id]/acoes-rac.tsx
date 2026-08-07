import Link from 'next/link';

import { AcaoRac } from '@rnc/core';

import { Button } from '@/components/ui/button';
import { rotaAcaoRac, rotuloAcaoRac } from '@/lib/detalhe-rac';

import { ModalCancelamentoRac } from './cancelamento-rac';

/**
 * Painel de ações do detalhe do RAC — as ações de **fluxo** do momento.
 *
 * Server Component. `acoesDisponiveisRac` (no servidor, na página) decide **quais**
 * ações a pessoa tem; aqui cada uma vira o widget certo:
 *
 * - `TRATAR`/`CONCLUIR`/`VERIFICAR` → **navegações** para telas próprias
 *   (`rotaAcaoRac`).
 * - `CANCELAR` → **modal** do próprio detalhe (`ModalCancelamentoRac`), sem tela.
 * - `CONCLUIR_ACAO` → **não** entra no painel: mora **por linha** no plano de
 *   ação (o botão "Concluir" de cada ação). `rotaAcaoRac` devolve `null` para ela.
 *
 * Rótulos e rotas saem de `lib/detalhe-rac.ts` — a fonte única, como no RNC.
 */
export function PainelAcoesRac({ racId, acoes }: { racId: string; acoes: readonly AcaoRac[] }) {
  // As ações de fluxo do painel: tudo menos a conclusão de ação (que é por linha).
  const doPainel = acoes.filter((acao) => acao !== AcaoRac.CONCLUIR_ACAO);
  if (doPainel.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {doPainel.map((acao) => {
        if (acao === AcaoRac.CANCELAR) {
          return <ModalCancelamentoRac key={acao} racId={racId} rotulo={rotuloAcaoRac(acao)} />;
        }

        const rota = rotaAcaoRac(acao, racId);
        if (rota === null) return null;

        return (
          <Button key={acao} asChild>
            <Link href={rota}>{rotuloAcaoRac(acao)}</Link>
          </Button>
        );
      })}
    </div>
  );
}
