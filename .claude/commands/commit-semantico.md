---
description: Orienta a criar commits semânticos e descritivos (Conventional Commits) no monorepo do Sistema de RNC. Mensagens detalham o quê, por quê e como. Git add modular — nunca misturar pacotes diferentes no mesmo commit. Prioridade: testes > core > db > web. Após o commit, arquiva o plano e marca no backlog os itens entregues como concluídos (✅).
---

# Commits Semânticos — Sistema de RNC

## Comandos Permitidos

**Usar APENAS:**
- `git branch --show-current` / `git status` — inspeção
- `git add` — adicionar arquivos ao stage
- `git commit` — criar commit com mensagem

**Commite sempre na branch atual.** Não crie branch nova (`git switch -c` / `git checkout -b`) nem troque de branch — o commit vai para onde o repositório já está.

Não usar: `git switch`, `git checkout`, `git push`, `git pull`, `git merge`, `git stash`, `git reset` ou outros comandos que trocam de branch, reescrevem histórico ou tocam o remoto.

---

## Regra de Ouro: Add Modular

**NUNCA misturar arquivos de pacotes diferentes no mesmo commit.**

Cada commit contém arquivos de **um único escopo**:
- Ou só testes (`**/test/**`)
- Ou só domínio (`packages/core/**`)
- Ou só dados (`packages/db/**`)
- Ou só web (`apps/web/**`)
- Ou só infra/config (`docker/**`, `pnpm-workspace.yaml`, `package.json` raiz, `.env.example`)

---

## Prioridade dos Commits

Seguir esta ordem ao criar múltiplos commits:

1. **Testes** — primeiro (os `*.test.ts` do comportamento que será implementado)
2. **Domínio** (`packages/core/`) — regra pura, máquina de estados, visibilidade, Zod
3. **Dados** (`packages/db/`) — schema, migration, seed
4. **Web** (`apps/web/`) — server actions, telas, componentes

> Dentro de um mesmo pacote, o commit dos testes vem antes do commit da implementação (TDD).

---

## Formato da Mensagem (Conventional Commits)

```
<tipo>(<escopo>): <resumo curto>

[corpo — descrição detalhada da tarefa]
```

Escopos usuais: `core`, `db`, `web`, `docker`, `config`.

### Mensagens descritivas (obrigatório)

O corpo deve responder:
- **O que** foi feito (quais arquivos, quais funções)
- **Por que** (problema resolvido, objetivo)
- **Como** (abordagem, quando relevante)

Exemplo:
```
feat(core): adicionar transição para AGUARDANDO_VERIFICACAO na tratativa

Implementa a transição EM_TRATATIVA -> AGUARDANDO_VERIFICACAO na máquina
de estados, guardada por papel (responsável designado) e pela presença de
disposição + assinatura. Inclui:
- Função pura de transição com rejeição de estado/papel inválido
- Evento de auditoria descrevendo de/para
- Schema Zod da tratativa com condicional de "Outro"
```

### Tipos principais

| Tipo   | Uso                           |
|--------|-------------------------------|
| `feat` | Nova funcionalidade           |
| `fix`  | Correção de bug               |
| `test` | Adicionar ou ajustar testes   |
| `refactor` | Refatoração sem mudar comportamento |
| `chore` | Manutenção, config, deps     |
| `docs` | Documentação / reference docs |
| `style` | Formatação (não altera lógica) |

### Regras do resumo (primeira linha)

- Imperativo, minúscula (exceto nomes): "adiciona" não "adicionado"
- Sem ponto final
- Máx. ~72 caracteres
- Específico o suficiente para entender a mudança

---

## Fluxo de Trabalho

### 1. Verificar alterações e branch atual

```bash
git status
git branch --show-current   # só para saber onde está — NÃO troque de branch
```

Commite na branch em que o repositório já está. Não crie nem troque de branch.

### 2. Agrupar por escopo

Classificar arquivos modificados em: testes, `packages/core/**`, `packages/db/**`, `apps/web/**`, infra/config.

### 3. Criar commits na ordem de prioridade

```bash
git add <arquivos-do-grupo>
git commit -m "<tipo>(<escopo>): <resumo>" -m "<corpo detalhado>"
```

---

## Exemplos

```bash
# Commit 1 — testes de domínio
git add packages/core/test/estado/transicao.test.ts
git commit -m "test(core): cobrir transicao da tratativa e casos proibidos" -m "Cobre EM_TRATATIVA -> AGUARDANDO_VERIFICACAO no caminho feliz, rejeicao por papel errado e por estado terminal."

# Commit 2 — implementação do domínio
git add packages/core/src/estado/
git commit -m "feat(core): implementar transicao da tratativa com guarda de papel" -m "Adiciona a transicao guardada por papel e assinatura, com evento de auditoria de/para."

# Commit 3 — web
git add apps/web/app/actions/preencher-tratativa.ts
git commit -m "feat(web): server action de tratativa com autorizacao e log" -m "Autentica, autoriza (responsavel designado + EM_TRATATIVA), valida com Zod compartilhado, grava estado + LogAuditoria em transacao e revalida a tela."
```

---

## Checklist antes de commitar

```
- [ ] Commit na branch atual — nenhuma branch criada nem troca de branch
- [ ] Arquivos agrupados por escopo (testes / core / db / web / config)
- [ ] Nenhum pacote misturado no mesmo commit
- [ ] Ordem: testes → core → db → web
- [ ] Resumo específico (não genérico)
- [ ] Corpo descrevendo o quê/por quê/como (quando relevante)
- [ ] Mensagem no formato: tipo(escopo): resumo + corpo
- [ ] Apenas git add e git commit (mais git status/branch --show-current para inspeção)
```

---

## Após o commit — arquivar o plano concluído

Se o(s) commit(s) concluem a execução de um plano em `.claude/plans/`, **sempre** arquive o tracking do plano — não apague e não pergunte:

### 1. Carimbar o horário do último passo

Abra `.claude/plans/<nome>.tasks.md`. O último bloco (validação / testes) normalmente está `pendente`, porque o agente **nunca** roda os testes — o commit só é pedido **depois** dos testes realizados e aprovados. Logo, o momento do commit É o fim desse passo.

```bash
date "+%Y-%m-%d %H:%M:%S"   # hora a usar no campo Fim
```

- Preencha o `Fim` do último passo com a hora atual.
- Se o passo tiver `Início`, calcule a `Duração`; senão deixe `—`.
- Troque `pendente` por concluído.
- Atualize a seção **Resumo** (etapas concluídas vs pendentes, tempo total).

### 2. Escrever o resumo do que foi implementado

**Sempre** acrescente ao final do `.tasks.md` uma seção **"Resumo do que foi implementado"** descrevendo a entrega real — não só o status das etapas:
- **O que** foi entregue (regras/actions/telas/schema principais que mudaram).
- **Por que** (problema resolvido ou objetivo).
- **Como** (abordagem, quando relevante) e quais testes cobrem a mudança.

Como o `.md` do plano será apagado, o `.tasks.md` arquivado passa a ser a única memória da entrega.

### 3. Arquivar o task e apagar o plano

```bash
mv ".claude/plans/<nome>.tasks.md" ".claude/plans/planos concluidos/"
rm ".claude/plans/<nome>.md"   # se existir
```

Assim `.claude/plans/` mantém só os planos em andamento, e o histórico de tempo + o resumo dos concluídos fica preservado em `planos concluidos/`.

### 4. Marcar o backlog como concluído (✅)

Abra `backlog-sistema-rnc.md` e conclua os itens que o plano entregou (lidos na seção **Backlog** do `.md` do plano — que ainda existe neste momento, ou do resumo do `.tasks.md` se já apagou o plano):

1. Troque a marca de cada **subtask** entregue de `🔄 ` para `✅ ` (ex.: `- ✅ Descrição detalhada obrigatória`).
2. **Rollup:** se **todos** os subtasks de uma **task** ficaram ✅, troque o marcador da task para ` — ✅` (ex.: `**T4.2 · Formulário de abertura** — ✅`). Se um subtask ainda ficou 🔄/pendente, a task continua 🔄.
3. **Rollup de fase:** se **todas** as tasks de uma **épica** ficaram ✅, marque a épica como concluída e registre a fase correspondente (tabela "Ordem sugerida") como concluída.
4. Siga a **Convenção de status** documentada no topo do backlog. Só marque ✅ o que de fato entrou no(s) commit(s) — nunca antecipe item não implementado.

O backlog é a fonte de verdade do progresso: depois deste passo ele reflete exatamente o que já está commitado.
