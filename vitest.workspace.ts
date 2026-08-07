import { defineWorkspace } from 'vitest/config';

// Roda os três pacotes num processo só, para que `vitest run --coverage` na raiz
// produza um relatório de cobertura agregado do monorepo inteiro. Cada projeto
// continua usando o seu próprio vitest.config.ts (o alias "@" da web, por
// exemplo), então `pnpm test` por pacote segue funcionando igual.
export default defineWorkspace([
  './packages/core',
  './packages/db',
  './apps/web',
]);
