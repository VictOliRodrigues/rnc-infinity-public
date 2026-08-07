import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Testes ficam fora de src/ (convenção do reference doc rnc-db).
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
