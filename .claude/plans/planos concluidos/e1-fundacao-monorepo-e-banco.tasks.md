# Tracking de execução — e1-fundacao-monorepo-e-banco

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** 2026-07-20 22:54:32

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Raiz do monorepo e ferramental | Monta o esqueleto do projeto com os três módulos (domínio, banco e web) sob um mesmo espaço de trabalho; define as ferramentas de tipagem, lint, formatação e testes, os scripts de desenvolvimento e build, e o arquivo de exemplo das variáveis de ambiente. Pausa para aprovação antes de seguir. | 2026-07-20 22:54:32 | 2026-07-20 23:01:01 | ~6min |
| 2 | Domínio: enums compartilhados cobertos por testes | Primeiro escreve os testes que fixam os conjuntos de perfis, estados do ciclo de vida, tipos de não conformidade e disposições — inclusive a garantia de que não existe estado de reabertura e de que os valores casam com o banco. Depois cria os enums que fazem esses testes passarem e o ponto de entrada do módulo de domínio. | 2026-07-20 23:01:01 | 2026-07-20 23:03:54 | ~3min |
| 3 | Banco: schema inicial e cliente de acesso | Define o schema dos quatro registros do sistema (setor, usuário, RNC e log de auditoria) com seus enums, índices e a chave única de numeração por ano; expõe o cliente de acesso ao banco para os demais módulos. A migração em si é aplicada na etapa final. | 2026-07-20 23:03:54 | 2026-07-20 23:05:21 | ~1min30s |
| 4 | Web: esqueleto mínimo da aplicação | Sobe a casca da aplicação web em português, com layout base e uma tela de espaço reservado, ligada aos módulos de domínio e de banco — o suficiente para rodar e buildar. Tema, componentes e telas de fluxo ficam para etapas seguintes. | 2026-07-20 23:05:21 | 2026-07-20 23:06:26 | ~1min |
| 5 | Aplicar a migração e validar tudo manualmente | Instalar as dependências, gerar a primeira migração e o cliente do banco, rodar a bateria de testes do domínio e conferir que a aplicação web sobe. Tudo executado manualmente pelo desenvolvedor — o agente não roda testes nem migrações. | — | 2026-07-20 23:22:03 | — |

---

## Resumo

**Tempo total (implementação, blocos 1–4):** ~11min30s (22:54:32 → 23:06:26). Bloco 5 (instalação, migração e validação manual) concluído pelo desenvolvedor antes do commit.

**Etapas:** 5/5 concluídas. Nenhuma pendente.

## Resumo do que foi implementado

**O quê.** A fundação técnica do Sistema de RNC (E1 · T1.1 + T1.2): um monorepo pnpm de três módulos que instala, tipa, linta, formata e builda, com a camada de dados completa da primeira migração.

- **Ferramental (config):** workspace pnpm (`apps/*`, `packages/*`), `tsconfig.base` strict com paths, ESLint flat config, Prettier, `.gitignore`, `.env.example` e os scripts orquestradores na raiz.
- **Domínio (`@rnc/core`):** os quatro enums compartilhados — `Papel`, `StatusRnc`, `TipoNaoConformidade`, `Disposicao` — como fonte de verdade única, TypeScript puro sem dependência de banco ou UI.
- **Dados (`@rnc/db`):** schema Prisma (PostgreSQL 16) com os quatro modelos da seção 7 do escopo (Setor, Usuario, Rnc, LogAuditoria), enums idênticos ao core, relações nomeadas para os múltiplos papéis de Usuario/Setor no Rnc, todos os índices obrigatórios e o único composto `(ano, sequencial)`; `PrismaClient` singleton exportado. `LogAuditoria` nasce append-only.
- **Web (`@rnc/web`):** esqueleto mínimo do Next (App Router) em pt-BR — layout raiz + página placeholder — que sobe e builda, ligado a `@rnc/core` e `@rnc/db`.

**Por quê.** É a primeira subida técnica: o repositório só tinha documentos. Sem esta base, nenhuma épica de negócio (abertura, tratativa, verificação) tem onde apoiar. Os enums nasceram no core já com a invariante de sincronia com o Prisma para nunca divergirem.

**Como / cobertura.** TDD estrito no domínio: os testes de enums foram escritos e validados (agente `conferir-testes`) antes da implementação. Seis testes em `packages/core/test/enums.test.ts` fixam o conjunto exato de cada enum (comparação independente de ordem), a invariante `chave === valor` que garante a sincronia core ↔ Prisma, e a guarda negativa "sem reabertura" (nenhum `REABERTA`, nenhum valor fora do conjunto, nenhuma duplicata). O schema Prisma é validado pelos comandos do Prisma (`migrate dev`, `generate`) rodados manualmente. Nenhuma regra transversal (estado, visibilidade, numeração, assinatura, escrita de log) foi implementada — apenas a fundação de dados dessas regras, que chegam em épicas posteriores (T4.1, T5.1, T7.4, T8.1).

**Commits:** `chore(config)` do workspace, `test(core)` dos enums, `feat(core)` do pacote de domínio, `feat(db)` do schema + client, `feat(web)` do esqueleto.
