Cria um plano de implementação detalhado para a tarefa descrita em $ARGUMENTS. Siga este processo **sem pular nenhuma etapa**:

---

## 0. Localizar no backlog OBRIGATÓRIO

Leia `backlog-sistema-rnc.md` (raiz) — **o backlog é o guia do que fazer e em que ordem.** Identifique o(s) item(ns) que a tarefa cobre (código da épica/task/subtask, ex.: `T4.2`). Se o usuário não indicou o item, proponha o **próximo item pendente** respeitando a ordem sugerida das fases e confirme. **Não altere o backlog neste passo** — planejar só lê; as marcas 🔄/✅ são feitas por `/exec-plan` e `/commit-semantico`.

## 1. Identificar camada e contexto

Determine se a tarefa afeta **domínio** (`packages/core`), **dados** (`packages/db`), **web** (`apps/web`) ou uma combinação. As fontes de verdade são `backlog-sistema-rnc.md` (o que/quando) e `escopo-sistema-rnc.md` (o como, raiz). A maioria das regras de negócio nasce em `packages/core` e sobe para `apps/web`.

## 2. Ler a referência OBRIGATÓRIO

Para cada camada identificada, leia o reference doc correspondente em `.claude/commands/rnc-*.md` e o trecho relevante de `escopo-sistema-rnc.md`. **Nunca pule esta etapa.** Extraia:
- Caminhos de arquivos de domínio / server action / componente envolvidos
- Schemas Zod e tipos compartilhados afetados
- Modelo de dados / schema Prisma (enums, campos, índices)
- Transição de estado e regra de visibilidade impactadas
- Padrões visuais e telas (para `apps/web`)

## 3. Ler o código atual

Com os caminhos identificados, abra **apenas** os arquivos que serão alterados. Para arquivos >500 linhas use `offset`/`limit`. Não vasculhe o repo inteiro — siga os imports a partir do ponto de entrada documentado.

## 4. Montar o plano e salvar

Salve em `.claude/plans/<nome-descritivo>.md` com **todas** as seções abaixo:

---

### Seções obrigatórias do plano

#### Backlog
Item(ns) do `backlog-sistema-rnc.md` que este plano implementa: código(s) da épica/task/subtask e o texto do subtask. Ex.: "E4 · T4.2 — Formulário de abertura". O `/exec-plan` usa esta lista para marcar 🔄 e o `/commit-semantico` para marcar ✅.

#### Contexto
O que o escopo e o reference doc dizem sobre esta área. O que o código atual faz. Qual é o gap entre o estado atual e o desejado.

#### O que muda
Lista clara de arquivos e o tipo de mudança, agrupada por pacote (`packages/core`, `packages/db`, `apps/web`).

#### Regra de negócio afetada
Se a tarefa toca a **máquina de estados**, a **regra de visibilidade**, a **assinatura eletrônica**, o **log de auditoria** ou a **numeração**: descreva a transição/regra antes e depois. Se não toca nenhuma, declare explicitamente.

#### Testes unitários (TDD — escrever ANTES da implementação)
Para cada função/comportamento novo:
- **Nome do teste** — descritivo, em português, no padrão do projeto
- **Input** — valor(es) de entrada
- **Output esperado** — valor de retorno ou efeito colateral
- **Importância** — caminho feliz, borda ou erro

Inclua obrigatoriamente: caminho feliz, ao menos um caso de borda e ao menos um de erro. Para regra de estado: transição **permitida** e **proibida** (estado/papel errado). Para visibilidade: cada papel com um caso que enxerga e um que não.

#### Implementação (executar APÓS os testes existirem)
Passo a passo, na ordem **domínio → dados → web**. Máximo 5 arquivos por fase; se exceder, dividir em fases e pedir aprovação entre elas.

#### Atualização de reference docs
Se a mudança afeta contrato de server action, schema Zod, enum/schema Prisma, transição de estado, regra de visibilidade ou comportamento de componente, liste os trechos de `.claude/commands/rnc-*.md` a reescrever e o novo conteúdo. Se nada for afetado, declare: "Nenhuma atualização de reference doc necessária."

#### Arquivos alterados
Tabela: `Arquivo | Pacote | Tipo de mudança | Motivo`.

#### O que NÃO muda
Explícito sobre o que permanece igual (schema, enums, assinaturas já gravadas, testes existentes, etc.).

---

## 5. Criar arquivo de tracking de execução

Junto com o plano, salve `.claude/plans/<nome-descritivo>.tasks.md`. O objetivo é medir quanto tempo cada etapa leva — o `/exec-plan` preenche `Início`, `Fim` e `Duração` durante a execução.

**Para quem é este arquivo:** o `.tasks.md` é uma narrativa do trabalho em **linguagem meio-termo** — alguém de fora acompanha, mas os termos do ofício são mantidos. O leitor típico conhece o produto e o vocabulário básico de desenvolvimento (domínio, banco, tela, action, componente, fluxo, testes), mas não precisa saber qual arquivo ou função foi tocado.

**Regras de redação das etapas:**

*O que entra:*
- Termos genéricos do ofício: `schema`, `migração`, `regra de domínio`, `action do servidor`, `payload`, `tipos`, `componente`, `fluxo`, `transição de estado`, `validação`, `visibilidade`, `assinatura`, `log de auditoria`, `card`, `modal`, `cobertura de testes`, `TDD`.
- Verbo no presente descrevendo o efeito: "implementa", "valida", "exibe", "grava", "bloqueia". Voz ativa.
- Agrupe etapas técnicas relacionadas em **um bloco coerente** quando formam a mesma entrega (ex.: "Domínio: nova transição de estado com regra de papel coberta por testes").

*O que NÃO entra:*
- Caminhos de arquivo (`packages/core/...`, `apps/web/...`).
- Nomes de classe/função/componente/schema específicos do projeto.
- Nomes de bibliotecas que não fazem diferença pro leitor (`Prisma`, `Zod`, `Next.js`, `Vitest`). Diga "banco", "validação", "web", "testes".
- Coloquialismos — tom profissional sem ser formal.

*Estrutura:*
- A descrição cobre **o que muda** (no produto/comportamento) e **a sequência das partes** daquele bloco, sem virar lista de arquivos.
- Sempre um **bloco final** "Aplicar migração (se houver) e validar tudo manualmente" como `pendente` — o agente nunca roda testes nem migrações.
- **Quantidade:** mínimo 3, máximo 6 blocos. Cada bloco é uma entrega significativa. Se passar de 6, funda blocos da mesma camada.

*Exemplos de títulos no tom certo:*
- "Domínio: nova transição de estado com guarda de papel coberta por testes"
- "Banco: novo campo, migração e índice"
- "Web: novo fluxo de tela, action com autorização e exibição pro usuário"
- "Atualizar os reference docs do projeto"
- "Aplicar a migração e validar tudo manualmente"

**Template:**

```markdown
# Tracking de execução — <nome-descritivo>

Tempo gasto em cada etapa. Linguagem meio termo: dá pra alguém de fora acompanhar, mas mantém os termos do trabalho.

**Início:** —

| # | Etapa | O que está sendo feito | Início | Fim | Duração |
|---|-------|------------------------|--------|-----|---------|
| 1 | Domínio: <entrega — regra/transição/validação coberta por testes> | <sequência: o que foi levantado do fluxo atual, os casos cobertos por testes antes do código, o que mudou na regra pura> | — | — | — |
| 2 | Banco: <entrega — schema, migração, índice> | <sequência: campo/enum novo, migração, ajuste no acesso a dados> | — | — | — |
| 3 | Web: <entrega — action, tela, exibição> | <sequência: action com autorização e validação, componente/modal, onde a informação aparece pro usuário> | — | — | — |
| 4 | Atualizar os reference docs | Refletir nos reference docs (.claude/commands/rnc-*.md) a nova regra, o campo e onde aparece na UI, para que próximos trabalhos tenham o contexto correto. | — | — | — |
| 5 | Aplicar a migração e validar tudo manualmente | Rodar a migração no banco local (se houver), executar a bateria de testes e validar visualmente o caminho feliz e as bordas que importam. | — | pendente | — |

---

## Resumo

Preenchido ao fim da execução: tempo total + etapas concluídas vs pendentes.
```

> Template é só base. Para tarefas que não tocam banco, ou não têm migração, ou são só lint/format, omita os blocos correspondentes. Cada bloco deve descrever uma entrega real.

## 6. Apresentar o plano — não executar

Mostre o resumo do plano ao usuário (mencione que o `.tasks.md` foi criado). **Não comece nenhuma implementação.** A execução só ocorre com `/exec-plan <nome>`.

## 7. Regra absoluta sobre testes

Nunca execute `pnpm test` nem qualquer variante. Nunca rode migrações. Lembre sempre o usuário de rodar os testes manualmente após a implementação.
