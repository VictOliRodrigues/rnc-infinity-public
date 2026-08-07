import type { MetadataRoute } from 'next';

/**
 * `robots.txt` (endurecimento T10.5 · Fase E-4).
 *
 * App 100% autenticada: nenhuma rota deve ser rastreada. O
 * `X-Robots-Tag: noindex, nofollow` já sai do `next.config.mjs` (impede a
 * INDEXAÇÃO de quem já bateu na rota); este arquivo barra o CRAWLING na porta —
 * o buscador nem chega a bater nas rotas para ver o header. Uma regra única,
 * global, negando tudo.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      disallow: '/',
    },
  };
}
