import { describe, expect, it } from 'vitest';

import { metadata } from '@/app/not-found';

/**
 * Teste TDD da tela 404 estável (@rnc/web, app/not-found) — T10.5 · Fase E-4.
 *
 * A tela `not-found` reusa o padrão `Card` do acesso-negado (mensagem genérica,
 * sem vazar detalhe de rota) e precisa ser um Server Component que exporta
 * `metadata` — só assim o `robots` de página vale. O ambiente do Vitest é `node`,
 * sem DOM: aqui NÃO se renderiza o componente, só se lê o `metadata` exportado
 * (o componente default nunca é chamado).
 *
 * Contrato: `app/not-found.tsx` exporta `metadata` com `robots` na forma de
 * objeto `{ index: false, follow: false }` (noindex) — a mesma intenção do
 * `robots.txt`, agora no nível da página de erro.
 */

describe('not-found — 404 marcada como noindex', () => {
  it('exporta metadata.robots com index e follow desligados', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
