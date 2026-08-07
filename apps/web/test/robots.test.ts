import { describe, expect, it } from 'vitest';

import robots from '@/app/robots';

/**
 * Teste TDD do `robots.txt` (@rnc/web, app/robots) — T10.5 · Fase E-4.
 *
 * A aplicação é 100% autenticada: nenhuma rota deve ser rastreada. O
 * `X-Robots-Tag: noindex, nofollow` já sai do `next.config.mjs`; o `robots.ts` é
 * o reforço que barra o CRAWLING na porta (o buscador nem chega a bater nas
 * rotas para ver o header).
 *
 * Contrato: `app/robots.ts` exporta como DEFAULT uma função `robots()` que
 * devolve `MetadataRoute.Robots` com uma regra única, global, que proíbe tudo —
 * `{ rules: { userAgent: '*', disallow: '/' } }`. A asserção é sobre o objeto
 * devolvido (uma regra única, não um array), como o plano fixa.
 */

describe('robots — proíbe todo o rastreamento', () => {
  it('devolve uma regra global que bloqueia a aplicação inteira', async () => {
    // `await` cobre tanto a forma síncrona quanto a assíncrona da função.
    const resultado = await robots();

    expect(resultado.rules).toEqual({ userAgent: '*', disallow: '/' });
  });
});
