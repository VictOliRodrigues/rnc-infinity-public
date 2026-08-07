import { diasParados, instanteParada, type MarcosRnc } from '@rnc/core';

import { cn } from '@/lib/utils';
import { estiloParadoHa, rotuloParadoHa } from '@/lib/parado';

/**
 * Exibição única da coluna "Parado há" (escopo §5.2).
 *
 * Usada pela **lista** e pelo **modal de pendências** — as duas telas que
 * precisam mostrar há quanto tempo cada RNC espera. Uma definição só: se a
 * política de faixas mudar (`FAIXAS_PARADO`), muda nos dois lugares.
 *
 * Junta as três peças na ordem certa: o core escolhe o carimbo de referência
 * pelo status (`instanteParada`) e conta os períodos de 24h (`diasParados`); a
 * web traduz o número em rótulo e faixa de cor (`lib/parado`).
 *
 * **A cor nunca é o único sinal** — o rótulo textual ("12 dias", "2 meses")
 * acompanha sempre. É o que faz a coluna funcionar em impressão preto e branco,
 * para quem não distingue as cores e no monitor de chão de fábrica.
 *
 * Server-friendly: sem estado, efeito ou handler. O `agora` é **injetado** por
 * quem renderiza, e não lido aqui, para que todas as linhas de uma mesma lista
 * sejam medidas contra o mesmo instante — senão duas RNC abertas no mesmo
 * segundo poderiam exibir números diferentes.
 */
export function ParadoHa({
  marcos,
  agora,
  className,
}: {
  marcos: MarcosRnc;
  agora: Date;
  className?: string;
}) {
  const desde = instanteParada(marcos);
  const dias = desde === null ? null : diasParados(desde, agora);

  return (
    <span
      className={cn('text-sm whitespace-nowrap', estiloParadoHa(dias), className)}
      // `null` = ciclo encerrado; o traço já diz isso visualmente, o título diz
      // para o leitor de tela.
      title={dias === null ? 'RNC encerrada — não está parada' : undefined}
    >
      {rotuloParadoHa(dias)}
    </span>
  );
}
