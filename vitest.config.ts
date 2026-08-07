import { defineConfig } from 'vitest/config';

// Config da raiz: só existe para as opções globais do Vitest (cobertura), que
// não podem ficar nos configs dos projetos quando se usa vitest.workspace.ts.
// A lista de testes de cada pacote vem do vitest.config.ts dele.
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      // "text" no terminal, "html" para navegar arquivo a arquivo em
      // coverage/index.html e "json-summary" para leitura por script/CI.
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: './coverage',
      // Sem `all` os arquivos nunca importados por nenhum teste ficariam de
      // fora e a cobertura sairia inflada.
      all: true,
      // Todo o código-fonte do projeto, sem isenção: se um arquivo executa em
      // produção, ele conta no denominador. Barrels, layouts, primitivos do
      // shadcn e o seed entram junto — a cobertura só é confiável como medida
      // se ninguém puder melhorá-la editando esta lista.
      include: [
        'packages/core/src/**/*.ts',
        'packages/db/src/**/*.ts',
        'packages/db/prisma/seed.ts',
        'apps/web/app/**/*.{ts,tsx}',
        'apps/web/lib/**/*.ts',
        'apps/web/components/**/*.tsx',
        'apps/web/middleware.ts',
      ],
      // Só o que não é código executável ou não é nosso.
      exclude: ['**/*.d.ts', 'packages/db/prisma/migrations/**'],
    },
  },
});
