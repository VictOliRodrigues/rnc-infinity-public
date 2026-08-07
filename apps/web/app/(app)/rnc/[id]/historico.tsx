import { formatarDataHora } from '@/lib/format';
import { linhaDoTempo, type EventoAuditoria } from '@/lib/historico-rnc';

/**
 * Histórico de alterações do detalhe (escopo §5.8) — E8 · T8.2.
 *
 * Server Component: sem estado, efeito ou handler. Quem decide o texto de cada
 * item é `lib/historico-rnc.ts` — regra pura e testada; este arquivo só desenha,
 * exatamente como `secoes.tsx` faz com `lib/detalhe-rnc.ts`.
 *
 * **Quem enxerga a RNC enxerga o histórico dela.** §5.8 põe o histórico dentro
 * do documento sem qualificar perfil, e a regra de visibilidade já foi aplicada
 * na consulta (`lib/consulta-auditoria.ts`), no `where`. Não há guarda de papel
 * aqui — registrar isso evita que uma revisão futura "conserte" a ausência.
 *
 * O **estado vazio é esperado**, não um erro: RNC anterior a E8 não tem log, e o
 * log não é retroativo. A frase diz isso em vez de deixar um bloco em branco.
 */
export function HistoricoRnc({ eventos }: { eventos: readonly EventoAuditoria[] }) {
  const itens = linhaDoTempo(eventos);

  return (
    <section className="bg-card space-y-4 rounded-lg border p-4">
      <div className="border-b pb-2">
        <h2 className="text-base font-semibold">Histórico de alterações</h2>
      </div>

      {itens.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nenhum registro de auditoria para esta RNC. O log passou a ser gravado a
          partir da implantação do histórico e não é retroativo.
        </p>
      ) : (
        <ol className="space-y-4">
          {itens.map((item) => (
            <li key={item.id} className="border-l-2 pl-4">
              <p className="text-sm font-medium">{item.titulo}</p>
              <p className="text-muted-foreground text-xs">
                {formatarDataHora(item.quando)} · {item.autor}
              </p>

              {item.alteracoes.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {item.alteracoes.map((alteracao) => (
                    <li
                      key={alteracao.campo}
                      className="text-muted-foreground text-xs break-words whitespace-pre-wrap"
                    >
                      {alteracao.texto}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
