# Backlog — Sistema de RNC + RAC

**Referência:** Escopo v1.0 (FOR 004 — VER 01) · Escopo v1.5 — Módulo RAC (FOR 005 — Ver.01)
**Data:** 22/07/2026

12 épicas · 47 tasks. Granularidade ampla — cada subtask é um item de trabalho, não um passo de implementação.

**v1.0** (E1–E10): fluxo de RNC, do registro ao encerramento. **v1.5** (E11–E12): módulo RAC, com o vínculo de volta ao RNC.

**Decisão de implantação:** o sistema ainda não subiu, e o RAC será construído **antes** do go-live. Por isso **E10 (implantação) executa por último — depois de E12 —**, publicando RNC e RAC de uma vez só. O número `E10` é anterior a essa decisão; a ordem real de execução está na tabela "Ordem sugerida" abaixo.

> **Fontes de verdade do "como":** o RNC vive em `escopo-sistema-rnc.md`; o RAC (E11–E12) vive em `escopo-modulo-rac.md`. Ao planejar um item do RAC, leia o escopo do módulo, não só o do RNC.

## Convenção de status

Marcação mantida pelos agentes do `.claude` durante o desenvolvimento. Este backlog é a fonte de verdade do progresso.

| Marca | Significado | Quem marca |
|---|---|---|
| ⬜ (ou sem marca) | Pendente | — |
| 🔄 | Em andamento | `/exec-plan` (executar-plano), ao começar a implementar |
| ✅ | Concluído | `/commit-semantico`, após o commit |

A marca vai no início do subtask (`- 🔄 …`) e da task (`**T1.1 …** — 🔄`). Regra de rollup: quando **todos** os subtasks de uma task ficam ✅, a task recebe ✅; quando **todas** as tasks de uma épica ficam ✅, a épica recebe ✅ e a fase correspondente da tabela abaixo é dada como concluída.

## Ordem sugerida

| Fase | Épicas | Resultado |
|---|---|---|
| 1 — ✅ | E1 · E2 · E3 | Sistema sobe, gente entra, admin cadastra |
| 2 — ✅ | E4 · E5 | Já dá pra abrir e consultar RNC |
| 3 — ✅ | E6 | Fluxo de tratativa fechado |
| 4 — ✅ | E7 · E8 | **Substitui o papel (RNC)** |
| 5 — ✅ | E9 | Exportação do RNC em PDF (FOR 004) |
| 6 — ✅ | E11 · E12 | **Módulo RAC** — ação corretiva, ligada ao RNC |
| 7 | E10 | **Implantação única** — sobe RNC + RAC de uma vez |

E8 (auditoria) começa junto com E4 — o log precisa nascer com as primeiras ações, não ser retrofitado depois.

**Sequenciamento — decisão tomada.** O sistema ainda não foi para produção, e a escolha é **construir o RAC antes de subir**. Consequências:

- **Um único go-live, no fim:** E11 → E12 → **E10**. A implantação é a última épica de execução e cobre RNC e RAC juntos.
- **Homologação e treinamento (T10.4) uma vez só**, sobre o sistema completo. Fazê-los antes do RAC obrigaria a treinar no RNC e retreinar no RAC.
- **T11.1 mexe em código já entregue do RNC** (o campo `numeroRac` vira vínculo real). Como a v1 **não** estará em produção quando isso rodar, a migração é sobre dados de desenvolvimento — sem risco de perda e sem depender do backup já estar de pé.
- **T10.3 (cutover) decidiu os dois sequenciais — ambos em 1** (24/07/2026): `RNC_SEQ_INICIAL="1"` e `RAC_SEQ_INICIAL="1"`. O risco de colisão com o papel está **encerrado, não ignorado**: a numeração em papel é sequência direta (`1, 2, 3`) e a do sistema é `0001/2026` / `RAC 0001/2026` — formatos diferentes, sem duplicação de identificação, mesmo com FOR 004 e FOR 005 em papel emitidos em 2026.
- **Infra (T10.1 backup, T10.2 rede) não tem retrabalho** em nenhuma ordem; como não há deploy durante o desenvolvimento do RAC, também não há ganho em adiantá-la. Fica junto no go-live.

> Alternativa descartada: subir a v1 (E10) antes do RAC deixaria o RNC nas mãos dos usuários mais cedo, mas exigiria um segundo release e uma segunda rodada de homologação/treinamento para o RAC. Só compensa se a pressa por liberar o RNC superar esse retrabalho.

---

## E1 — Fundação técnica — ✅

Monorepo de pé, banco rodando, container subindo.

**T1.1 · Monorepo e ferramental** — ✅
- ✅ Workspace pnpm com `apps/web`, `packages/db`, `packages/core`
- ✅ TypeScript, ESLint, Prettier, scripts de dev e build
- ✅ Variáveis de ambiente e `.env.example`

**T1.2 · Banco e ORM** — ✅
- ✅ Prisma apontando pro Postgres
- ✅ Schema inicial: Setor, Usuario, Rnc, LogAuditoria e enums
- ✅ Primeira migration e geração do client

**T1.3 · Docker** — ✅
- ✅ Compose com `db`, `web` e `proxy`
- ✅ Dockerfile multi-stage da aplicação
- ✅ TZ `America/Sao_Paulo`, volume nomeado, migrations no boot

**T1.4 · Seed e bootstrap** — ✅
- ✅ Setor e RGQ iniciais com senha temporária
- ✅ Parâmetro do sequencial inicial da numeração
- ✅ Comando de reset do ambiente de desenvolvimento

**T1.5 · Base de UI** — ✅
- ✅ Tailwind e shadcn/ui, layout e tema
- ✅ Componentes comuns: tabela, modal, campos, badge de status
- ✅ Formatação pt-BR de data e hora

---

## E2 — Autenticação e assinatura — ✅

Entrar no sistema e assinar documento.

**T2.1 · Login e sessão** — ✅
- ✅ Verificação de credencial com Argon2id
- ✅ Cookie `httpOnly`, expiração de 8h por inatividade
- ✅ Logout

**T2.2 · Proteção de rotas** — ✅
- ✅ Middleware de sessão
- ✅ Guardas por perfil (Comum / Líder de setor / RGQ)
- ✅ Tela de acesso negado e redirecionamentos

**T2.3 · Ciclo de senha** — ✅
- ✅ Troca de senha pelo próprio usuário
- ✅ Senha temporária com troca obrigatória no primeiro login
- ✅ Política mínima de senha

**T2.4 · Rate limit** — ✅
- ✅ Bloqueio após 5 erros em 15 minutos no login
- ✅ Mesmo bloqueio no modal de assinatura

**T2.5 · Assinatura eletrônica** — ✅
- ✅ Componente reutilizável de confirmação de senha
- ✅ Gravação do carimbo: usuário, nome, data e hora
- ✅ Exibição padronizada "Assinado eletronicamente por…"

---

## E3 — Cadastros administrativos — ✅

Usuários e setores nas mãos do RGQ.

**T3.1 · Setores** — ✅
- ✅ Listar, criar, renomear, inativar
- ✅ Aviso ao inativar setor com usuário ativo ou RNC em aberto

**T3.2 · Usuários** — ✅
- ✅ Listar, criar, editar, inativar
- ✅ Atribuição de perfil e setor
- ✅ Reset de senha gerando temporária

**T3.3 · Regras de integridade** — ✅
- ✅ Bloqueio de inativar ou rebaixar o último RGQ ativo
- ✅ Username único e validações de cadastro
- ✅ Inativos somem das seleções e permanecem no histórico

---

## E4 — Abertura de RNC — ✅

A porta de entrada do processo.

**T4.1 · Numeração** — ✅
- ✅ Sequencial por ano gerado dentro da transação de criação
- ✅ Unicidade de (ano, sequencial)
- ✅ Número inicial configurável

**T4.2 · Formulário de abertura** — ✅
- ✅ Campos automáticos: número, data de abertura, emitente, setor
- ✅ Tipos de não conformidade em múltipla marcação
- ✅ Campo condicional de cliente/fornecedor
- ✅ Descrição detalhada obrigatória

**T4.3 · Validação e envio** — ✅
- ✅ Data do ocorrido não futura nem posterior à abertura
- ✅ Schemas Zod compartilhados cliente/servidor
- ✅ Assinatura do emitente e transição para `ABERTA`

---

## E5 — Listagem, visibilidade e pendências — ✅

O que cada perfil enxerga, e o que está esperando por ele.

**T5.1 · Regra de visibilidade** — ✅
- ✅ Implementar as três regras em `packages/core`
- ✅ Aplicar em toda consulta de RNC, sem exceção
- ✅ Testes cobrindo os três perfis

**T5.2 · Lista de RNC** — ✅
- ✅ Colunas, paginação e ordenação padrão do mais antigo
- ✅ Coluna "Parado há" derivada dos carimbos
- ✅ Filtros de status, período, setor, tipo e busca por número

**T5.3 · Modal de pendências** — ✅
- ✅ Consulta de pendências por perfil
- ✅ Contador no ícone
- ✅ Link direto pra tela de preenchimento (aponta para o detalhe; o destino final de cada pendência chega com as telas de E6/E7, e está isolado em `lib/rota-pendencia.ts` para mudar num ponto só)

**T5.4 · Detalhe do RNC** — ✅
- ✅ Três seções em leitura com carimbos de assinatura
- ✅ Seções não preenchidas esmaecidas com o status
- ✅ Ações contextuais conforme perfil e estado (a regra do §6 está implementada e testada; os botões aparecem **desabilitados** porque as telas de ação são E6/E7)

---

## E6 — Tratativa — ✅

Da designação até a disposição assinada.

**T6.1 · Designação** — ✅
- ✅ Modal de seleção de responsável, com setor ajustável
- ✅ Transição `ABERTA` → `EM_TRATATIVA`
- ✅ Entrada nas pendências do responsável

**T6.2 · Redesignação** — ✅
- ✅ Troca de responsável durante a tratativa
- ✅ Ajuste das pendências dos dois lados
- ✅ Registro de quem trocou, quando e para quem (a designação vigente fica na própria RNC; o histórico completo é T8.1)

**T6.3 · Formulário de tratativa** — ✅
- ✅ Bloco de leitura da seção do emitente
- ✅ Disposições em múltipla marcação, com "Outro" em texto livre
- ✅ Descrição da disposição e data da resolução selecionável

**T6.4 · Envio** — ✅
- ✅ Assinatura do responsável
- ✅ Transição para `AGUARDANDO_VERIFICACAO`
- ✅ Guarda de servidor: só o designado preenche

---

## E7 — Verificação de eficácia e encerramento — ✅

O fecho do ciclo, e o único caminho de saída.

**T7.1 · Formulário de verificação** — ✅
- ✅ Leitura das duas seções anteriores
- ✅ Data da reinspeção, "solução adequada" Sim/Não, observações
- ✅ Nº da RAC condicional e obrigatório no "Não"

**T7.2 · Encerramento** — ✅
- ✅ Transições para `ENCERRADA_EFICAZ` e `ENCERRADA_INEFICAZ`
- ✅ Confirmação explícita de que a ação é irreversível
- ✅ Nº da RAC em destaque no detalhe

**T7.3 · Cancelamento** — ✅
- ✅ Cancelamento pelo RGQ com justificativa obrigatória
- ✅ Bloqueio em RNC já encerrado

**T7.4 · Máquina de estados** — ✅
- ✅ Centralizar todas as transições em `packages/core`
- ✅ Bloquear transição inválida no servidor, não só na UI

---

## E8 — Auditoria e correção pós-assinatura — ✅

Rastreabilidade — a parte que o auditor vai olhar.

**T8.1 · Log de auditoria** — ✅
- ✅ Escrita em todas as ações relevantes
- ✅ Antes/depois em jsonb, com usuário, IP e data
- ✅ Garantia de que o log não é editável nem apagável

**T8.2 · Histórico no detalhe** — ✅
- ✅ Linha do tempo legível do RNC
- ✅ Definir quem enxerga: RGQ apenas ou todos que veem o RNC

**T8.3 · Correção pós-assinatura** — ✅
- ✅ Edição pelo RGQ com justificativa obrigatória
- ✅ Marcação visual de campo corrigido
- ✅ Registro completo do antes e do depois

---

## E9 — Exportação em PDF — ✅

O registro no formato aprovado.

**T9.1 · Layout** — ✅
- ✅ Reprodução do FOR 004: três seções, caixas de marcação, rodapé "FOR 004 - VER 01"
- ✅ Carimbos de assinatura no lugar das linhas de assinatura

**T9.2 · Geração** — ✅
- ✅ Ação de exportação a partir do detalhe
- ✅ Respeito à regra de visibilidade
- ✅ RNC parcialmente preenchido também exporta

**T9.3 · Conferência** — ✅
- ✅ Comparação lado a lado com o formulário em papel
- ✅ Validação com o RGQ antes de fechar a fase

---

## E10 — Operação e implantação — 🔄

Colocar em produção sem perder dado nem confundir gente. **Executa por último (após E12): é o go-live único de RNC + RAC.**

> **Parâmetros reais decididos em 24/07/2026:** acesso por **IP:8091**, **HTTP simples** (sem domínio, sem certificado) · backup diário às **01:00**, retenção de **30 dias**, em **pasta local do servidor** (`BACKUP_DIR_HOST`) · cutover com **corte seco** · ambas as séries começando em **1** · RGQ inicial: **a pessoa responsável pela Gestão da Qualidade**.

> **Por que a épica continua 🔄 com todo o código commitado.** O que faltava de **código e documento** foi entregue em 24/07/2026 (proxy, seed dentro do Docker, backup, runbook, roteiro de homologação e guias de treinamento). Os cinco subtasks ainda 🔄 não dependem de implementação: dependem de **execução no servidor** no dia da virada — ensaio de restauração, cadastro dos setores e usuários reais, a sessão de treinamento e os ajustes de última hora — mais a cópia do backup para a rede, que está **entregue e desligada** por decisão consciente (D1). O condutor dessa etapa é o `docs/runbook-implantacao.md`.

**T10.1 · Backup** — 🔄
- ✅ `pg_dump` diário automático (o dump cobre o banco inteiro — RNC e RAC juntos) — serviço `backup` no compose, com `backup.sh` (dump publicado só depois de conferido: piso de tamanho, índice legível, as 6 tabelas presentes) e `agendador.sh` (laço com catch-up: servidor desligado na hora marcada faz o backup assim que voltar)
- 🔄 Cópia para fora do host do Docker — **entregue e desligada** (decisão D1): o `vigia-backup.ps1` já implementa a cópia via `robocopy` com retenção própria no destino, e o parâmetro `-Destino` vem **vazio**. Ligar é preencher um parâmetro na Tarefa Agendada; nenhum código muda. Desvio consciente de §9, registrado em `docs/operacao-backup.md` (Parte 7)
- 🔄 Teste de restauração — o backup que nunca foi restaurado não existe. O **procedimento** está escrito (`docs/operacao-backup.md`, Parte 4: ensaio em banco descartável, nunca por cima do de produção); o subtask só fecha quando o ensaio for **executado** no servidor

**T10.2 · Publicação na rede** — ✅
- ✅ Proxy publicado na rede (**IP:porta**, com nome de domínio possível sem retrabalho) — o subtask original pedia nome amigável (`rnc.local`); a decisão foi acesso por IP:porta, sem DNS nem hosts. O `Caddyfile` responde no endereço **curinga `:80`**, que casa IP literal, `localhost` **e** qualquer nome futuro sem nova edição. Bloco nomeado teria dado 404 de corpo vazio na aplicação inteira, `/login` inclusive
- ✅ Definição de HTTPS interno ou HTTP simples — **decidido: HTTP simples**. `SESSION_COOKIE_SECURE` fica `false`; os quatro passos do HTTPS futuro estão comentados no fim do `Caddyfile`
- ✅ Ajuste de fuso e locale nos containers — `tzdata` na imagem (sem ele o `TZ` caía em UTC calado)

**T10.3 · Cutover** — 🔄
- ✅ **Sequencial inicial de cada série** — decidido: **ambos em 1** (`RNC_SEQ_INICIAL="1"`, `RAC_SEQ_INICIAL="1"`). Sem colisão com o papel: os formatos são diferentes. Junto, a correção de que `RAC_SEQ_INICIAL` **passa a chegar ao contêiner** — antes era lida por `criarRac` mas nunca injetada, e o `.env` não tinha efeito em produção
- 🔄 Cadastro dos setores e usuários reais — o seed cria **só** "Gestão da Qualidade" e o primeiro RGQ (zero setor placeholder permanente); o resto entra pela tela no dia da virada, com roteiro em `docs/runbook-implantacao.md`
- ✅ Convívio papel/sistema — **decidido: corte seco**. Os documentos em papel em aberto seguem no papel até encerrar; nada é redigitado no sistema. O subtask era pergunta antes desta sessão; agora é o registro da decisão

**T10.4 · Homologação e treinamento** — 🔄
- ✅ Roteiro de teste do fluxo completo nos três perfis — **RNC e RAC** — `docs/roteiro-homologacao.md`, em 6 partes (acesso e conta · RNC ponta a ponta em 11 passos · RAC ponta a ponta em 10 passos · casos de borda com a URL literal a colar · sessão de 8h · ajustes), a rodar na stack isolada do `compose.homolog.yml` para não consumir a numeração de produção
- 🔄 Treinamento curto por papel: emitente e responsável da tratativa (RNC); responsável pelo processo e responsável de ação (RAC); RGQ nos dois — **o material está entregue** (`docs/treinamento/`, cinco guias de uma folha + `guias-para-impressao.html` para sair em A4); falta **dar** o treinamento
- 🔄 Ajustes de última hora

**T10.5 · Endurecimento para exposição pública (VPS + Coolify + HTTPS)** — ✅

> **Mudança consciente de premissa (decidida 27/07/2026):** a produção passa a mirar **VPS pública + Coolify + HTTPS**, revisando a decisão de T10.2 (IP:porta, HTTP simples, LAN) e o §9 do escopo ("rede local apenas"). O perfil **LAN Windows/Docker Desktop continua suportado** (memória `ambiente-producao-e10-decidido`) — os dois convivem. Cuidado operacional: `SESSION_COOKIE_SECURE=true` só depois do HTTPS de pé; o fail-safe (`secure=true` quando `NODE_ENV=production`) resolve isso sem depender do operador, mantendo `false` funcional no perfil dev/LAN HTTP. Base: auditoria de segurança de 27/07/2026. Plano: `.claude/plans/seguranca-deploy-vps-publica-coolify.md`. **1º ciclo (P0+P1) = Fases A–D.**

- ✅ **Fase A (P0) — Cookie e cabeçalhos para domínio público:** `secure` com fail-safe em produção + nome `__Host-rnc_sessao` quando secure + piso do `SESSION_SECRET` 16→32 (`lib/sessao-token.ts`), nome do cookie derivado do modo secure no `middleware.ts`/`lib/sessao.ts`, cabeçalhos de segurança estáticos + `poweredByHeader:false` (`next.config.mjs`) e CSP com nonce no `middleware.ts` em **Report-Only** primeiro
- ✅ **Fase B (P1) — Veracidade do IP e revogação de sessão:** `Usuario.senhaAlteradaEm` (schema + migração), IP de auditoria pelo hop confiável do proxy (último endereço do `x-forwarded-for`, `x-real-ip` removido — `lib/auditoria.ts`), `HASH_DUMMY` para igualar o tempo do login + gravar `senhaAlteradaEm` na troca (`app/actions/autenticacao.ts`), recusa de token com `iat < senhaAlteradaEm` + teto absoluto de sessão (`lib/sessao.ts`)
- ✅ **Fase C (P1) — DoS na exportação e nas escritas:** semáforo de concorrência de render de PDF (`lib/limite-render.ts`), throttle `pdf:` nas rotas de PDF do RNC e do RAC (fecha o DoS HIGH), e a chave `criacao:<usuarioId>` fiada em `abrirRnc`/`abrirRac` com teto próprio `MAX_CRIACAO=20` (2º ciclo). `renderToStream` **avaliado e descartado** (enfraqueceria o semáforo — prenderia a vaga no download do cliente)
- ✅ **Fase D (P1) — Validação de entrada e fidelidade da trilha do RAC:** validar `rncOrigemId`/`novaAcaoDeId` no schema de abertura de RAC + `.max(N)` nos arrays de ações (`packages/core`), amarrar `racId` ao `where` do `updateMany` de `concluirAcaoRac` (`packages/db`), usar `analise.data.*` + exigir RNC de origem `ENCERRADA_INEFICAZ` (`app/actions/rac.ts`)
- ✅ **Fase E (P2, 2º ciclo) — Defesa em profundidade:** `robots.ts` + `X-Robots-Tag`, `serverActions.allowedOrigins` + `bodySizeLimit`, telas `global-error`/`not-found` com `noindex`, política de senha (mínimo 12 + dicionário de vazadas), e virar a CSP de Report-Only para definitiva
- ✅ **Fase F (P3, 2º ciclo) — Deploy e operação Coolify:** runbook `docs/deploy-coolify.md` (Traefik com Force HTTPS/HSTS/reescrita do XFF, env pelo cofre, firewall de host, backup Linux com offsite e cifra, `pnpm audit` no CI), pin da imagem base por digest e separação dos textos do perfil LAN × VPS. **Código/docs entregues;** o pin usa placeholder `PREENCHER_NO_GOLIVE` — o digest real e a execução no servidor (firewall, Coolify, cert, drill de restore) ficam para o go-live, guiados pelo runbook

---

# v1.5 — Módulo RAC (FOR 005)

Reaproveita toda a fundação da v1 (login, assinatura, usuários/setores, auditoria, pendências, PDF, Docker, backup). O trabalho novo é quase todo domínio. Nenhum perfil novo — o "Responsável pelo Processo" é designado por RAC, como era o responsável da tratativa no RNC.

> **Escopo do "como":** `escopo-modulo-rac.md`.

---

## E11 — RAC: abertura e tratamento — ✅

Do registro da não conformidade até o tratamento assinado, incluindo o vínculo com o RNC e o desvio da causa raiz.

**T11.1 · Modelo, numeração e vínculo com o RNC** — ✅
- ✅ Entidade Rac, RacAcao e enums (StatusRac, FormaDeteccao, TipoAcaoRac)
- ✅ Numeração própria `RAC 0001/2026`, sequencial anual gerado em transação, número inicial configurável
- ✅ Migração do RNC: `numeroRac` texto → nota legada, mais o vínculo real `rncOrigemId` no RAC
- ✅ Detalhe do RNC passa a listar o(s) RAC(s) originado(s)

**T11.2 · Abertura do RAC (RGQ)** — ✅
- ✅ Campos automáticos: número e data de abertura
- ✅ Data da detecção, responsável pelo processo, descrição da NC e abrangência
- ✅ Forma de detecção com campo condicional (nº de auditoria, processo ou texto)
- ✅ Transição para `ABERTO` e entrada nas pendências do responsável

**T11.3 · Abertura a partir de um RNC reprovado** — ✅
- ✅ Na verificação do RNC (resultado "Não"), oferecer abrir/vincular RAC
- ✅ RAC nasce com forma de detecção "Registro de Saídas Não Conformes", vínculo e descrição pré-preenchidos
- ✅ Abertura opcional: o RNC encerra ineficaz mesmo sem o RAC na hora

**T11.4 · Ação imediata e análise de eficácia** — ✅
- ✅ Ações imediatas (campo 3): descrição, responsável e prazo, uma ou mais
- ✅ Análise da ação imediata (campo 4): eficaz Sim/Não, com responsável e data
- ✅ A resposta do campo 4 é registro do resultado da contenção — não bifurca o formulário (correção de 05/08/2026)

**T11.5 · Causa raiz, ações corretivas e desdobramentos** — ✅
- ✅ Causa raiz em texto livre (campo 5), obrigatória em todo RAC
- ✅ Plano de ações corretivas (campo 6): descrição, responsável, setor e prazo
- ✅ Desdobramentos ISO (campos 7, 8, 9): três Sim/Não com texto, referências a PGM e Riscos como externos
- ✅ Assinatura do responsável pelo processo e transição para `AGUARDANDO_VERIFICACAO`

---

## E12 — RAC: plano de ação, verificação e saída — ✅

O acompanhamento das ações, o fecho do ciclo pelo RGQ e o encadeamento de nova ação.

**T12.1 · Plano de ação e pendências** — ✅
- ✅ Ações (imediatas e corretivas) aparecem no sino de pendências do responsável de cada uma
- ✅ Marcação de ação concluída, com carimbo de quem e quando
- ✅ Acompanhamento do plano inteiro no detalhe, por responsável pelo processo e RGQ

**T12.2 · Verificação e encerramento (RGQ, campo 10)** — ✅
- ✅ Implementação e eficácia (Sim/Não), observações e assinatura
- ✅ Encerramento `ENCERRADO_EFICAZ` / `ENCERRADO_INEFICAZ`, com confirmação de irreversibilidade
- ✅ Nova Ação: ao reprovar, abrir novo RAC vinculado (cadeia via `novaAcaoDeId`) e gravar o número
- ✅ Cancelamento pelo RGQ com justificativa; transições centralizadas em `packages/core`

**T12.3 · Visibilidade, permissões e auditoria** — ✅
- ✅ Regra de visibilidade do RAC espelhando a do RNC (responsável pelo processo, responsável de ação, setor, RGQ)
- ✅ Matriz de permissões por estado e papel
- ✅ Log de auditoria cobrindo abertura, designação, assinaturas, verificação, nova ação e cancelamento

**T12.4 · Exportação em PDF (FOR 005)** — ✅
- ✅ Reprodução do FOR 005: campos 1 a 10, formas de detecção, rodapé "For 005 - Ver.01"
- ✅ Carimbos de assinatura no lugar das linhas (responsável do processo e RGQ)
- ✅ Respeito à visibilidade; RAC parcialmente preenchido também exporta
- ✅ Conferência lado a lado com o formulário em papel e validação com o RGQ — `docs/conferencia-for-005.md` registra o aceite dado em 24/07/2026, com a divergência da forma de detecção (linha de texto em vez das seis caixas) explicitamente aceita
