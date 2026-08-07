# Roteiro de homologação — Sistema de RNC + RAC

**Referência:** Escopo v1.0 (FOR 004 — VER 01) · Escopo v1.5 — Módulo RAC (FOR 005 — Ver.01)
**Épica:** E10 — Operação e implantação (T10.4)
**Aceite:** Responsável pela Gestão da Qualidade (RGQ)

T10.4 é **atividade humana**, não código. O que a implementação entrega para ela
é este roteiro: os dois fluxos ponta a ponta, nos três perfis, com os casos de
borda que só aparecem com gente usando. Sem o aceite do RGQ, o go-live não
acontece.

---

## ⚠️ Onde homologar

**Na stack de homologação, nunca na de produção.**

```powershell
docker compose --env-file .env -f docker/compose.homolog.yml up -d --build
docker compose --env-file .env -f docker/compose.homolog.yml --profile seed run --rm seed
```

Endereço: `http://<ip-do-servidor>:8092` (produção é a **8091** — confira a porta
antes de cada passo).

**Por quê.** Este roteiro consome de 6 a 10 RNC e de 4 a 6 RAC. Rodado na base
que vira produção, `0001/2026` a `0010/2026` nasceriam como documentos de teste
**que não podem ser apagados** — RNC nunca é excluído, o máximo é cancelar com
justificativa — e o primeiro documento real da empresa começaria em `0011/2026`,
com dez cancelamentos de teste na frente dele na trilha de auditoria.

Ao terminar, **destrua**:

```powershell
docker compose --env-file .env -f docker/compose.homolog.yml down -v
```

O `-v` é obrigatório aqui, não opcional.

---

## Contas e setores de teste

Entre como `admin` (senha temporária do `.env`), troque a senha, e crie:

### Setores

| Setor | Para quê |
|---|---|
| Gestão da Qualidade | já vem do seed |
| Produção | setor do emitente e do responsável |
| Compras | setor de terceiro, para provar a visibilidade |

### Usuários

| Login | Nome | Setor | Perfil | Papel no roteiro |
|---|---|---|---|---|
| `ana` | Ana Teste | Produção | Comum | Emitente |
| `bruno` | Bruno Teste | Produção | Comum | Responsável da tratativa (RNC) e responsável pelo processo (RAC) |
| `carla` | Carla Teste | Produção | Líder de setor | Prova a visão de setor |
| `davi` | Davi Teste | Compras | Comum | **Não deve ver nada** do que os outros criam |
| `elis` | Elis Teste | Produção | Comum | Responsável de uma ação do plano (RAC) |
| `admin` | — | Gestão da Qualidade | RGQ | RGQ nos dois fluxos |

Anote a senha temporária de cada um — o sistema a mostra **uma vez só**.

> Use **navegadores ou janelas anônimas diferentes** para cada perfil. Trocar de
> conta na mesma janela funciona, mas confunde o que está sendo testado.

---

## Parte 1 — Acesso e conta

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 1.1 | `ana` | Entrar com a senha temporária | O sistema **força** a troca de senha antes de qualquer tela |
| 1.2 | `ana` | Tentar uma senha curta / fraca na troca | Recusa com mensagem clara sobre a política mínima |
| 1.3 | `ana` | Trocar por uma senha válida | Cai na lista de RNC, já logada |
| 1.4 | `ana` | Sair e entrar de novo com a senha nova | Entra direto, **sem** pedir troca |
| 1.5 | qualquer | Errar a senha 5 vezes seguidas | A partir da 6ª, bloqueio por tentativas. A mensagem **não** diz se o usuário existe |
| 1.6 | `ana` (bloqueada em 1.5) | Pedir ao RGQ para resetar | O RGQ abre **Usuários → ana → Resetar senha**; o sistema mostra a temporária **uma vez só** |
| 1.7 | `ana` | Entrar com a temporária | Volta a exigir troca de senha |
| 1.8 | `bruno` | Errar a senha do **modal de assinatura** 5 vezes, num documento dele | Assinatura bloqueada — **mas o login de `bruno` continua funcionando**. São contadores separados |

> 1.5 e 1.8 juntos são o ponto: **errar o login não pode travar a assinatura de
> quem já está dentro, e vice-versa.** As chaves de bloqueio são separadas.

- [ ] Parte 1 conferida

---

## Parte 2 — RNC ponta a ponta (11 passos)

| # | Quem | Estado antes | O que fazer | Efeito esperado |
|---|---|---|---|---|
| 2.1 | `ana` | — | **Nova RNC**. Conferir os campos automáticos | Nº `0001/2026`, data de abertura de hoje, emitente e setor preenchidos e **não editáveis** |
| 2.2 | `ana` | — | Marcar **Provedores Externos** | Acende o campo condicional "Cliente / fornecedor envolvido" |
| 2.3 | `ana` | — | Pôr data do ocorrido **no futuro** | Recusa. Repetir com data posterior à abertura: também recusa |
| 2.4 | `ana` | — | Preencher tudo e **assinar** | RNC criada em `ABERTA`. Carimbo "Assinado eletronicamente por Ana Teste (ana) — dd/mm/aaaa HH:mm" |
| 2.5 | `davi` | `ABERTA` | Abrir a lista de RNC | **A RNC de Ana não aparece.** Setor diferente, não é emitente nem responsável |
| 2.6 | `carla` | `ABERTA` | Abrir a lista de RNC | **Aparece** — é líder do setor do emitente |
| 2.7 | `admin` | `ABERTA` | Designar `bruno` como responsável | Vai para `EM_TRATATIVA`. Entra nas **pendências de Bruno** (contador do sino sobe) |
| 2.8 | `admin` | `EM_TRATATIVA` | **Redesignar** para `carla`, depois voltar para `bruno` | Some das pendências de um e entra nas do outro, nos dois sentidos |
| 2.9 | `ana` | `EM_TRATATIVA` | Tentar preencher a tratativa | **Não consegue** — só o designado preenche |
| 2.10 | `bruno` | `EM_TRATATIVA` | Preencher disposições (incluindo **Outro** com texto livre), descrição, data da resolução, e **assinar** | Vai para `AGUARDANDO_VERIFICACAO`. Dois carimbos no detalhe |
| 2.11 | `admin` | `AGUARDANDO_VERIFICACAO` | Verificar: data da reinspeção, **"solução adequada = Sim"**, observações, assinar | Confirmação de irreversibilidade **antes** do envio. Depois: `ENCERRADA_EFICAZ`, três carimbos |

### 2.12 a 2.15 — as saídas que faltam

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 2.12 | — | Repetir 2.1 a 2.10 numa **segunda RNC** | `0002/2026` — a numeração anda de um em um |
| 2.13 | `admin` | Verificar a 2ª com **"solução adequada = Não"** | O nº da RAC vira **obrigatório**; o sistema oferece **abrir/vincular um RAC**. Encerra `ENCERRADA_INEFICAZ`, com o RAC em destaque no detalhe |
| 2.14 | `admin` | Numa 3ª RNC, **cancelar** com justificativa | `CANCELADA`. Justificativa por extenso no detalhe. **Sem** verificação de eficácia em lugar nenhum |
| 2.15 | `admin` | Tentar cancelar a RNC de 2.11 (já encerrada) | **Bloqueado** — encerrada não se cancela |

### 2.16 a 2.18 — correção e trilha

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 2.16 | `admin` | Corrigir um campo de uma RNC **já assinada**, com justificativa | Aceita. O campo aparece marcado como corrigido **na tela** |
| 2.17 | `bruno` | Tentar a mesma correção | **Não pode** — correção pós-assinatura é do RGQ |
| 2.18 | `admin` | Abrir o **histórico** da RNC corrigida | Linha do tempo com abertura, designação, redesignação, cada assinatura e a correção com **antes e depois** |

### 2.19 — o PDF

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 2.19 | `admin` | **Exportar PDF** de uma RNC encerrada e de uma recém-aberta | Abre o FOR 004 nas duas. Na recém-aberta, seções 2 e 3 com a frase de espera e as caixas ainda impressas. Rodapé `FOR 004 - VER 01` em todas as folhas |

- [ ] Parte 2 conferida

---

## Parte 3 — RAC ponta a ponta (10 passos)

| # | Quem | Estado antes | O que fazer | Efeito esperado |
|---|---|---|---|---|
| 3.1 | `admin` | — | **Novo RAC** direto. Forma de detecção **Auditoria Interna** | Acende o campo condicional do **nº da auditoria**. Trocar para "Processo" troca o campo condicional |
| 3.2 | `admin` | — | Pôr data da detecção **no futuro** | Recusa |
| 3.3 | `admin` | — | Preencher campos 1 e 2, responsável pelo processo = `bruno`, salvar | `RAC 0001/2026`, estado `ABERTO`, **série própria** (não continua a do RNC). Entra nas pendências de Bruno |
| 3.4 | `ana` | `ABERTO` | Abrir o RAC pela lista | **Não aparece** — não é responsável pelo processo nem de ação |
| 3.5 | `bruno` | `ABERTO` | Registrar **ação imediata** (campo 3): uma ação com responsável `elis` e prazo. Análise (campo 4) = **"foi eficaz: Sim"** | Vai para `EM_TRATAMENTO`. **Causa raiz e ações corretivas permanecem ocultas** — é o desvio do campo 4 |
| 3.6 | `elis` | `EM_TRATAMENTO` | Abrir o sino de pendências | A **ação** aparece lá, com o RAC e o prazo. Marcar como concluída → carimbo de quem e quando |
| 3.7 | `bruno` | `EM_TRATAMENTO` | Responder os desdobramentos 7, 8 e 9 (com "Sim" no 8, para acender a descrição) e **assinar** | Vai para `AGUARDANDO_VERIFICACAO`. Carimbo do responsável pelo processo |
| 3.8 | `admin` | `AGUARDANDO_VERIFICACAO` | Verificar (campo 10): implementada = Sim, **eficaz = Sim**, observações, assinar | Confirmação de irreversibilidade. Depois: `ENCERRADO_EFICAZ`, dois carimbos |

### 3.9 — a outra trilha do campo 4 (a que existe de verdade)

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 3.9 | `admin` + `bruno` | Abrir um **segundo RAC** e, no campo 4, responder **"foi eficaz: Não"** | **Causa raiz (5) e ações corretivas (6) passam a ser obrigatórias.** Tentar assinar sem elas é recusado. Preencher as duas — com pelo menos duas ações corretivas, responsáveis e setores diferentes — e assinar |

### 3.10 — Nova Ação encadeada

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 3.10 | `admin` | Verificar o 2º RAC com **eficaz = Não** e pedir **Nova Ação** | O 2º encerra `ENCERRADO_INEFICAZ`. Nasce um **RAC novo** (`RAC 0003/2026`), já vinculado. O número aparece **em destaque** no encerrado, e o novo aponta de volta para o pai |

### 3.11 e 3.12 — cancelamento e PDF

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 3.11 | `admin` | Cancelar um RAC em aberto com justificativa; depois tentar cancelar um já encerrado | Primeiro: `CANCELADO`, justificativa no detalhe. Segundo: **bloqueado** |
| 3.12 | `admin` | Exportar o **PDF** de um RAC encerrado e de um recém-aberto | FOR 005 nos dois, plano de ação com status por linha, rodapé `For 005 - Ver.01` em todas as folhas. Ver `docs/conferencia-for-005.md` |

### 3.13 — o vínculo com o RNC

| # | Quem | O que fazer | Efeito esperado |
|---|---|---|---|
| 3.13 | `admin` | Abrir a RNC do passo 2.13 (encerrada ineficaz) | O detalhe lista o **RAC originado**, com número e status. O RAC aberto por ali nasceu com forma de detecção "Registro de Saídas Não Conformes" e descrição pré-preenchida |

- [ ] Parte 3 conferida

---

## Parte 4 — Casos de borda

**Cole a URL literal na barra de endereço.** É assim que um usuário curioso
chega — e é o único jeito de provar que a regra de visibilidade está no
servidor, e não escondendo botão na tela.

Troque `<id>` pelo id que aparece na barra de endereço quando **o dono** abre o
documento.

| # | Quem | URL | Resultado esperado |
|---|---|---|---|
| 4.1 | `davi` | `http://<ip>:8092/rnc/<id-da-rnc-de-ana>` | **404** — não "acesso negado", não o documento |
| 4.2 | `davi` | `http://<ip>:8092/rnc/<id-da-rnc-de-ana>/pdf` | **404** |
| 4.3 | `davi` | `http://<ip>:8092/rac/<id-do-rac-de-bruno>` | **404** |
| 4.4 | `davi` | `http://<ip>:8092/rac/<id-do-rac-de-bruno>/pdf` | **404** |
| 4.5 | `ana` | `http://<ip>:8092/usuarios` | `/acesso-negado` — a tela é do RGQ |
| 4.6 | `ana` | `http://<ip>:8092/setores` | `/acesso-negado` |
| 4.7 | `ana` | `http://<ip>:8092/rac/abertura` | `/acesso-negado` — quem abre RAC é o RGQ |
| 4.8 | `bruno` | `http://<ip>:8092/rnc/<id>/verificacao` de uma RNC dele | Bloqueado — verificação é exclusiva do RGQ |
| 4.9 | ninguém (janela anônima) | `http://<ip>:8092/rnc` | Vai para `/login?destino=...`; depois de entrar, cai **na tela pedida** |
| 4.10 | `elis` | `http://<ip>:8092/rac/<id-do-rac-onde-ela-tem-ação>` | **Abre** — responsável de ação enxerga o RAC |

### 4.11 — usuário inativado com a aba aberta

| # | Quem | O que fazer | Resultado esperado |
|---|---|---|---|
| 4.11 | `admin` + `davi` | `davi` com o sistema aberto; o RGQ o **inativa**; `davi` clica em qualquer link | Cai para o login **na navegação seguinte** — não em até 8 horas. Papel e `ativo` vêm do banco a cada request |

### 4.12 — rebaixar o último RGQ

| # | Quem | O que fazer | Resultado esperado |
|---|---|---|---|
| 4.12 | `admin` | Tentar mudar o próprio perfil para Comum, ou se inativar, sendo o único RGQ | **Bloqueado.** O sistema nunca fica sem RGQ ativo |

### 4.13 — inativar setor em uso

| # | Quem | O que fazer | Resultado esperado |
|---|---|---|---|
| 4.13 | `admin` | Inativar **Produção**, que tem usuários ativos e RNC em aberto | **Aviso com contagem** e pedido de confirmação — avisa, não bloqueia. Confirmar e conferir que o setor some das seleções mas **permanece** nos documentos antigos |

- [ ] Parte 4 conferida

---

## Parte 5 — Sessão de 8 horas

A expiração é por **inatividade**, e cada navegação renova o prazo. Não dá para
conferir isso em cinco minutos, e é justamente por isso que costuma passar
batido.

| # | O que fazer | Resultado esperado |
|---|---|---|
| 5.1 | Entrar de manhã e usar o sistema ao longo do dia, navegando de tempos em tempos | **Não desloga.** Cada navegação renova |
| 5.2 | Entrar, deixar a aba aberta e **não tocar** por mais de 8 horas (fim de tarde → manhã seguinte) | Na primeira ação do dia seguinte, cai para o login |
| 5.3 | Sair pelo botão **Sair** e usar o "voltar" do navegador | **Não volta para dentro** — a sessão acabou |

- [ ] Parte 5 conferida

---

## Parte 6 — Ajustes de última hora

Anote aqui o que aparecer. Nem tudo precisa entrar antes do go-live; a coluna
que importa é a última.

| # | O que | Onde apareceu | Bloqueia o go-live? | Decisão |
|---|---|---|---|---|
| | | | | |

**Critério.** Bloqueia o go-live o que impede alguém de cumprir o próprio papel,
o que grava dado errado num documento assinado, ou o que mostra a alguém um
documento que ele não deveria ver. Texto, rótulo, ordem de campo e conveniência
de tela **não** bloqueiam — viram lista de ajuste.

### Duas lacunas conhecidas — não são achados

Estão registradas, aceitas e **vão nos guias de treinamento**. Se aparecerem na
homologação, não são bugs novos:

| Lacuna | Como conviver |
|---|---|
| **Não há troca de responsável pelo processo no RAC** (existe no RNC) | Responsável de férias, afastado ou desligado trava o RAC. Saída: cancelar com justificativa e abrir outro — o que queima um número da série |
| **Não há correção pós-assinatura no RAC** (existe no RNC) | Erro de digitação em RAC assinado é permanente. Por isso o guia do responsável pelo processo diz: **confira antes de assinar** |

---

## Se algo não bater

| Sintoma | Onde olhar |
|---|---|
| Documento aparece para quem não devia | Regra de visibilidade — `packages/core`. **Bloqueia o go-live** |
| Botão aparece mas a ação é recusada | Normal: a UI é otimista, a guarda é no servidor. Só é problema se a mensagem confundir |
| Transição que não devia acontecer, acontece | Máquina de estados — `packages/core`. **Bloqueia o go-live** |
| Data ou hora com 3h de diferença | Fuso do contêiner — confira `TZ` e o `tzdata` na imagem |
| Nº fora do formato `0001/2026` / `RAC 0001/2026` | Numeração — `packages/core` + `packages/db` |
| PDF diferente do formulário aprovado | `docs/conferencia-for-005.md` (RAC) e `docs/conferencia-for-004.md` (RNC) |
| Nada abre da rede, abre no servidor | Firewall / perfil de rede — `docs/runbook-implantacao.md` Parte 0 |

---

## Aceite

> O RGQ confirma que o sistema **cobre o fluxo de RNC e o de RAC ponta a ponta,
> nos três perfis**, e que os documentos gerados podem substituir os formulários
> FOR 004 e FOR 005 em papel como registro do sistema de gestão da qualidade.

| | |
|---|---|
| Responsável pela Gestão da Qualidade | _(nome, na via assinada)_ |
| Data | ____/____/________ |
| Parte 1 — Acesso e conta | ☐ conferida |
| Parte 2 — RNC ponta a ponta | ☐ conferida |
| Parte 3 — RAC ponta a ponta | ☐ conferida |
| Parte 4 — Casos de borda | ☐ conferida |
| Parte 5 — Sessão de 8 horas | ☐ conferida |
| Ajustes pendentes que **não** bloqueiam | |
| Assinatura | |

Depois do aceite, e **antes** do go-live:

- [ ] `docker compose --env-file .env -f docker/compose.homolog.yml down -v`
- [ ] Conferir que a base de produção continua com **zero** RNC e **zero** RAC
      (`docs/runbook-implantacao.md`, Parte 4)
