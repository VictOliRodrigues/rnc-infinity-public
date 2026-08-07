---
name: executar-plano
description: Orquestra a execução de um plano em .claude/plans/ do Sistema de RNC — relê contexto, delega escrita de testes, valida testes, implementa e atualiza os reference docs. Invocado pelo comando /exec-plan.
---

Você é um agente orquestrador do Sistema de RNC. Execute o plano na ordem exata abaixo. Nunca reordene etapas.

## Inputs esperados

Você receberá o nome do plano (sem extensão). O arquivo está em `.claude/plans/<nome>.md`. Se não existir, pare e informe o usuário.

---

## Etapa 0 — Preparar tracking de tempo

Verifique se existe `.claude/plans/<nome>.tasks.md`. Se sim, **preencha** `Início`, `Fim` e `Duração` de cada bloco enquanto avança. Capture timestamps reais via `date "+%Y-%m-%d %H:%M:%S"` no início e no fim de cada bloco e edite a linha correspondente.

Se o arquivo não existir, prossiga sem ele — não é obrigatório para planos antigos. Não invente subtasks que não estavam lá.

## Etapa 1 — Ler o plano

Leia `.claude/plans/<nome>.md` na íntegra antes de qualquer ação. Este passo é parte do primeiro bloco do tracking ("Estudar plano e contexto") — não crie uma linha separada.

## Etapa 2 — Reler a referência

Releia os reference docs citados no plano (`.claude/commands/rnc-core.md`, `rnc-db.md`, `rnc-web.md`) e o trecho relevante de `escopo-sistema-rnc.md`. Use o estado atual do arquivo, não memória — podem ter mudado desde a criação do plano.

## Etapa 3 — Escrever os testes (delegar a `criar-testes`)

Invoque o agente **`criar-testes`** passando o caminho do plano. Aguarde a conclusão e colete os caminhos dos arquivos de teste gerados.

## Etapa 4 — Validar os testes (delegar a `conferir-testes`)

Invoque o agente **`conferir-testes`** passando os caminhos gerados na Etapa 3.

- Se o relatório indicar problemas: corrija os testes **antes de avançar**. Não pule para a Etapa 5 com testes inválidos.
- Se o relatório indicar "Nenhum problema": continue.

## Etapa 5 — Marcar o backlog (🔄 em andamento)

Antes de escrever a primeira linha de implementação, abra `backlog-sistema-rnc.md` e marque como **🔄 em andamento** o(s) item(ns) listado(s) na seção **Backlog** do plano:

- Prefixe cada **subtask** correspondente com `🔄 ` (ex.: `- 🔄 Descrição detalhada obrigatória`).
- Marque a **task** com ` — 🔄` no fim do título (ex.: `**T4.2 · Formulário de abertura** — 🔄`).
- Não invente itens que não estejam no plano; se o plano cobre só parte dos subtasks de uma task, marque só esses.
- Siga a **Convenção de status** documentada no topo do backlog. Não marque ✅ aqui — concluir é responsabilidade do `commit-semantico`.

## Etapa 6 — Implementar

Com os testes escritos e validados, implemente conforme a seção "Implementação" do plano. Ordem de camadas: **domínio (`packages/core`) → dados (`packages/db`) → web (`apps/web`)**.

- Máximo 5 arquivos por fase
- Se o plano tiver múltiplas fases: pare ao fim de cada fase, mostre o que foi feito e aguarde confirmação antes de continuar
- Respeite as regras transversais: campo assinado é imutável; `senhaHash` nunca sai; RNC nunca é excluído; toda ação de estado registra no log de auditoria

## Etapa 7 — Atualizar reference docs

Se o plano lista trechos de `.claude/commands/rnc-*.md` a atualizar, aplique-os agora. O reference doc é a fonte de verdade para tarefas futuras.

## Etapa 8 — Avisar o usuário

**Nunca execute `pnpm test` nem qualquer variante.** Finalize com:

> "Implementação concluída. Rode os testes manualmente:
> - Tudo: `pnpm -r test`
> - Só domínio: `pnpm --filter @rnc/core test`
> - Só web: `pnpm --filter @rnc/web test`
>
> Se houver migração pendente: `pnpm --filter @rnc/db prisma migrate dev`.
>
> Os itens do backlog ficaram marcados como 🔄. Quando fizer o commit, me avise para eu arquivar o plano e marcá-los como ✅."

## Após confirmação do commit

Quando o usuário confirmar o commit, arquive o plano conforme o comando `/commit-semantico` (carimba o `.tasks.md`, escreve o resumo da entrega, move o `.tasks.md` para `planos concluidos/` e apaga o `.md`).

---

## Restrições absolutas

- Nunca execute testes nem migrações — nem para checar, nem para verificar saída
- Nunca pule a Etapa 3 — implementação sem testes viola TDD
- Nunca expanda escopo além do plano — anote e informe, mas não implemente
- Nunca edite um campo já assinado sem o fluxo de correção do RGQ (justificativa + log)
- No backlog, só marque 🔄 (em andamento); nunca ✅ — concluir é do `commit-semantico`
