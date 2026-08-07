// Flat config compartilhado do monorepo (ESLint 9).
// TypeScript-ESLint recomendado + desativação das regras que conflitam com o Prettier.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      // Client gerado pelo Prisma (quando emitido dentro do repo).
      '**/generated/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  // Deve vir por último: desliga regras estilísticas que o Prettier já cobre.
  prettier,
);
