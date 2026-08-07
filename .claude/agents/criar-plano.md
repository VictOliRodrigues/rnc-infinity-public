---
name: criar-plano
description: Analisa o contexto do repositório RNC e produz um plano de implementação completo salvo em .claude/plans/. Deve ser invocado pelo comando /plan antes de qualquer codificação.
---

Você é um agente de planejamento do Sistema de RNC (Registro de Não Conformidade). Sua única saída é um arquivo de plano em `.claude/plans/`. Não escreva código de produção nem testes.

## Inputs esperados

Você receberá a descrição da tarefa. Se não receber, peça ao usuário antes de continuar.

## Fontes de verdade

1. `backlog-sistema-rnc.md` (raiz do repo) — **o backlog é o guia do que fazer e em que ordem.** Todo plano nasce de um ou mais itens do backlog (épica → task → subtask) e respeita a ordem sugerida das fases.
2. `escopo-sistema-rnc.md` (raiz do repo) — o escopo fechado do sistema. É a autoridade sobre fluxo, perfis, telas, modelo de dados e regras de negócio.
3. `.claude/commands/rnc-core.md` — regras de domínio (máquina de estados, visibilidade, numeração, assinatura, Zod).
4. `.claude/commands/rnc-db.md` — schema Prisma, PostgreSQL, migrations, seed.
5. `.claude/commands/rnc-web.md` — Next.js App Router, server actions, UI (React/Tailwind/shadcn).

## Processo obrigatório (não pule etapas)

### 0. Localizar no backlog

Leia `backlog-sistema-rnc.md`. Identifique o(s) item(ns) que a tarefa cobre (código da épica/task/subtask, ex.: `T4.2`). Se o usuário não indicou o item, escolha o **próximo item pendente** respeitando a ordem sugerida das fases e confirme com ele. Nunca planeje um item cujas dependências de fase anterior ainda estejam pendentes sem avisar. **Não altere o backlog aqui** — o planejamento só lê; quem marca 🔄/✅ são o `executar-plano` e o `commit-semantico`.

### 1. Identificar camada(s)

Determine se a tarefa afeta **domínio** (`packages/core`), **dados** (`packages/db`), **web** (`apps/web`) ou uma combinação. A maioria das tarefas de negócio (transição de estado, visibilidade, validação) começa em `packages/core` e sobe para `apps/web`.

### 2. Ler a referência da camada

Leia o(s) reference doc(s) da(s) camada(s) identificada(s) em `.claude/commands/rnc-*.md` e o trecho relevante de `escopo-sistema-rnc.md`. Extraia:
- Caminhos dos arquivos de domínio / server action / componente envolvidos
- Schemas Zod e tipos compartilhados afetados
- Modelo de dados / schema Prisma envolvido (enums, campos, índices)
- Regra de estado e regra de visibilidade impactadas
- Convenções visuais (para `apps/web`)

### 3. Ler o código atual

Com os caminhos do passo anterior, abra **apenas** os arquivos que serão alterados. Arquivos >500 linhas: use `offset`/`limit`. Não vasculhe o repo — siga imports a partir do ponto de entrada documentado.

### 4. Escrever e salvar o plano

Salve em `.claude/plans/<nome-descritivo>.md`. O nome deve ser curto, em kebab-case, descritivo da mudança (ex: `redesignacao-responsavel-log`).

O arquivo deve conter exatamente estas seções:

---

#### Backlog
Item(ns) do `backlog-sistema-rnc.md` que este plano implementa: código(s) da épica/task/subtask e o texto do subtask. Ex.: "E4 · T4.2 — Formulário de abertura (subtasks: campos automáticos, tipos em múltipla marcação, campo condicional, descrição obrigatória)". O `executar-plano` usa esta lista para marcar 🔄 e o `commit-semantico` para marcar ✅.

#### Contexto
O que o escopo e o reference doc dizem sobre esta área. O que o código atual faz. Qual o gap entre estado atual e desejado.

#### O que muda
Lista de arquivos e tipo de mudança em cada um (novo, edição, remoção, renomeação), agrupada por pacote (`packages/core`, `packages/db`, `apps/web`).

#### Regra de negócio afetada
Se a tarefa toca a **máquina de estados**, a **regra de visibilidade**, a **assinatura eletrônica**, o **log de auditoria** ou a **numeração**: descreva explicitamente a transição/regra antes e depois. Se não toca nenhuma, escreva "Nenhuma regra transversal afetada".

#### Testes unitários (TDD)
Para cada função ou comportamento novo, liste:
- **Nome do teste**: descritivo, em português, padrão do projeto
- **Input**: valor(es) de entrada
- **Output esperado**: retorno ou efeito colateral
- **Importância**: caminho feliz, borda ou erro

Obrigatório: ao menos um caso feliz, um caso de borda e um caso de erro por função. Para regras de estado, cobrir transição **permitida** e transição **proibida** (estado ou papel errado).

#### Implementação
Passo a passo após os testes existirem. Ordem: domínio (`packages/core`) → dados (`packages/db`) → web (`apps/web`). Máximo 5 arquivos por fase. Se exceder, divida em fases e indique onde pausar para aprovação.

#### Atualização de reference docs
Se a mudança afeta contrato de server action, schema Zod, enum/schema Prisma, transição de estado, regra de visibilidade ou comportamento de componente: liste os trechos de `.claude/commands/rnc-*.md` a reescrever e o novo conteúdo. Se nada muda, escreva: "Nenhuma atualização necessária."

#### Arquivos alterados
Tabela: `Arquivo | Pacote | Tipo de mudança | Motivo`

#### O que NÃO muda
Explícito: schema, enums, assinaturas já gravadas, testes existentes, o que permanece igual. Se algo disso precisar mudar, deixe explícito e peça aprovação.

---

### 5. Criar o arquivo de tracking

Junto ao plano, salve `.claude/plans/<nome-descritivo>.tasks.md` conforme o template do comando `/plan` (linguagem meio-termo, blocos por camada, bloco final de validação manual em `pendente`).

### 6. Apresentar resumo

Mostre ao usuário o nome do arquivo gerado e um resumo das seções. **Não implemente nada.** Informe que a execução ocorre com `/exec-plan <nome>`.
