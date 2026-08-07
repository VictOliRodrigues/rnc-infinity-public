import Link from 'next/link';

import { listarRacsDoRnc } from '@/lib/consulta-rac';

/**
 * Seção "Ações corretivas originadas" do detalhe do RNC (escopo do módulo RAC
 * §8) — E11 · T11.1.
 *
 * Server Component `async`: lê os RAC vinculados a este RNC por
 * `lib/consulta-rac.ts` (`listarRacsDoRnc`) e os desenha com número, status e o
 * link para o detalhe do RAC. **Sem visibilidade de RAC** — quem chegou ao
 * detalhe do RNC já passou pela visibilidade dele; ver a nota de `consulta-rac`.
 *
 * **Nasce vazia.** Em pré-produção nenhum RAC tem `rncOrigemId` ainda (o vínculo
 * real é escrito quando o Plano 2 liga a abertura à verificação do RNC), então a
 * seção mostra a frase de estado vazio — plumbing à frente do dado, como a
 * abertura de RNC (E4) apareceu na lista só em E5.
 *
 * **O link aponta para `/rac/[id]`, que ainda não existe** — o detalhe do RAC
 * chega no Plano 2. É a mesma antecipação deliberada: o endereço já é o
 * definitivo, e passa a funcionar quando a tela for construída.
 *
 * O rótulo do status sai do valor do enum: um mapa pt-BR próprio do RAC
 * (`status-rac.ts`, espelho de `status-rnc.ts`) é do Plano 2, com as leituras
 * que o consomem. Aqui, como a seção nasce vazia, ele é plumbing.
 */
export async function RacsOriginados({ rncId }: { rncId: string }) {
  const racs = await listarRacsDoRnc(rncId);

  return (
    <section className="bg-card space-y-4 rounded-lg border p-4">
      <div className="border-b pb-2">
        <h2 className="text-base font-semibold">Ações corretivas originadas</h2>
      </div>

      {racs.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nenhuma ação corretiva (RAC) foi originada a partir deste RNC.
        </p>
      ) : (
        <ul className="space-y-2">
          {racs.map((rac) => (
            <li
              key={rac.id}
              className="flex flex-wrap items-center justify-between gap-2 border-l-2 pl-4"
            >
              <Link
                href={`/rac/${rac.id}`}
                className="text-sm font-medium underline-offset-4 hover:underline"
              >
                {rac.numero}
              </Link>
              <span className="text-muted-foreground rounded-md border px-2 py-0.5 text-xs">
                {rac.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
