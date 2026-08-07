# Escopo — Sistema de RNC (Registro de Não Conformidade)

**Base documental:** FOR 004 — VER 01 (Infinity System)
**Versão do escopo:** 1.0 — fechado para desenvolvimento
**Data:** 20/07/2026

---

## 1. Objetivo e delimitação

Digitalizar o ciclo completo do formulário FOR 004 — da abertura da não conformidade até a verificação de eficácia — preservando a estrutura de três seções do papel (Emitente → Responsável da Tratativa → Gestão da Qualidade) e garantindo rastreabilidade compatível com os requisitos de informação documentada da ISO 9001 (itens 8.7 e 10.2).

O sistema **substitui o papel**. Não pretende ser um módulo de qualidade completo — ver seção 11.

---

## 2. Perfis de acesso

| Perfil | Quem é | O que enxerga e faz |
|---|---|---|
| **Comum** | Qualquer colaborador cadastrado | Abre RNC; responde a tratativa quando é o responsável designado. Enxerga **apenas os RNC em que ele aparece pessoalmente** |
| **Líder de setor** | Quem responde pelo setor | Tudo do comum, mais: enxerga **todos os RNC em que seu setor aparece**, como emitente ou como responsável |
| **RGQ (admin)** | Responsável pela Gestão da Qualidade | Enxerga tudo. Designa e redesigna responsável, faz a verificação de eficácia, cancela, gerencia usuários e setores |

Podem existir **vários RGQ**, todos com privilégios idênticos. Qualquer um deles designa, verifica e encerra qualquer RNC — o campo "Responsável pela Gestão da Qualidade" grava quem de fato assinou.

**Regras de conta:**

- Não existe autocadastro. Só o RGQ cria conta.
- Não existe "esqueci minha senha" por e-mail. Só o RGQ reseta, gerando senha temporária.
- Senha temporária força troca no primeiro login.
- Usuário e setor **não são excluídos, são inativados** — excluir de fato quebraria o histórico dos RNC já registrados. Na interface o botão pode continuar se chamando "Excluir"; o efeito é sumir das listas de seleção e permanecer no histórico.
- **O sistema não permite ficar sem RGQ ativo.** Inativar ou rebaixar o último é bloqueado com mensagem explícita.
- O primeiro admin é criado por *seed* na primeira subida do container (`admin` + senha temporária, troca obrigatória).

---

## 3. Ciclo de vida do RNC

```
        [Emitente preenche e assina]
                   │
                   ▼
               ABERTA ─────────────────► CANCELADA
                   │                     (RGQ, com justificativa)
     [RGQ designa responsável + setor]
                   │
                   ▼
             EM TRATATIVA ◄──┐
                   │         │ [RGQ redesigna outro responsável]
                   └─────────┘
                   │
    [Responsável preenche disposição e assina]
                   │
                   ▼
        AGUARDANDO VERIFICAÇÃO
                   │
          [RGQ faz a reinspeção]
             ┌─────┴─────┐
        Sim  ▼           ▼  Não → informa nº da RAC
    ENCERRADA         ENCERRADA
    (EFICAZ)          (INEFICAZ)
```

Todo caminho termina em estado fechado. **Não existe reabertura:** quando a solução é reprovada, o RNC encerra como ineficaz e o nº da RAC registra para onde o tratamento foi. O ciclo de ação corretiva acontece fora deste sistema.

**Regra transversal:** campo assinado não é mais editável. Correção depois da assinatura só pelo RGQ, com justificativa obrigatória e registro no log de auditoria.

---

## 4. Assinatura eletrônica

Toda assinatura do fluxo — abertura, tratativa e verificação — exige **reconfirmação da senha** em um modal antes do envio. Confirmada, o sistema grava nome, usuário e data/hora, e o campo é exibido como:

> Assinado eletronicamente por **João da Silva** (jsilva) — 20/07/2026 14:32

O mesmo bloqueio do login se aplica ao modal: 5 erros em 15 minutos trava temporariamente.

> **Nota de atrito:** a exigência na abertura é a que mais pesa, porque é a ação mais frequente e justamente a que se quer incentivar. Se o pessoal reclamar na prática, é a primeira a relaxar — as duas assinaturas seguintes são as que fecham o registro e importam mais.

---

## 5. Telas

### 5.1 Login
Usuário e senha. Sem cadastro, sem recuperação automática. Bloqueio temporário após 5 tentativas erradas em 15 minutos. Se `precisaTrocarSenha = true`, redireciona direto para a troca.

### 5.2 Lista de RNC (tela inicial)

Colunas: Nº · Data de abertura · Emitente · Setor do emitente · Tipo · Responsável · Status · **Parado há**.

> "Parado há" é calculado dos carimbos que já existem (`dataAbertura`, `designadoEm`, `assinadoResponsavelEm`), não é campo novo. Como não há prazo formal na v1, é ele que dá a noção de urgência — 3 dias e 3 meses não podem parecer a mesma coisa na tela. Ordenação padrão: mais antigo primeiro.

**Regra de visibilidade:**

```
COMUM           →  emitente = eu  OU  responsável = eu

LÍDER DE SETOR  →  o acima, mais:
                   setor do emitente = meu setor  OU  setor do responsável = meu setor

RGQ             →  tudo
```

A�ões na tela, para todos os perfis: botão **"Abrir RNC"** e ícone de **pendências** com contador (modal, seção 5.3).

O RGQ tem ainda:

- Botão **"Pendentes"**, com dois filtros rápidos:
  - *Aguardando tratativa* — designados e ainda não respondidos, mais os ainda sem responsável
  - *Aguardando verificação de eficácia* — tratativa concluída, esperando reinspeção
- Acesso a **Usuários** e **Setores**

Filtros para todos: status, período, setor, tipo de não conformidade, busca por número. Lista paginada desde o primeiro dia.

### 5.3 Modal de pendências

- **Comum e líder de setor:** RNC em `EM_TRATATIVA` onde a pessoa é o responsável designado. Ser líder não faz o modal mostrar pendência dos outros — o modal é "o que *eu* preciso responder".
- **RGQ:** agrupado em (a) sem responsável designado, (b) aguardando verificação de eficácia.

Ordenado do mais antigo para o mais novo, com o tempo parado em cada linha. Clicar leva direto à tela de preenchimento.

### 5.4 Abertura de RNC

| Campo | Origem |
|---|---|
| RNC Nº | **Gerado pelo sistema**, somente leitura |
| Data de abertura | **Gerada pelo sistema** (data/hora do envio), imutável |
| Nome do emitente | Do usuário logado, somente leitura |
| Setor | Do cadastro do usuário, somente leitura |
| Data do ocorrido | Selecionável. Não pode ser futura nem posterior à abertura |
| Não conformidade identificada | **Múltipla escolha:** Produto/Serviço · Provedores Externos · Reclamação de Clientes · Falha de Processos Internos |
| Cliente / fornecedor envolvido | Texto livre. **Aparece e vira obrigatório** quando marcar "Provedores Externos" ou "Reclamação de Clientes" |
| Descrição detalhada | Texto longo, obrigatório |
| Assinatura do emitente | Modal de senha (seção 4) |

Após o envio o RNC entra em `ABERTA` e aparece na fila do RGQ.

### 5.5 Designação e redesignação (RGQ)

Modal simples: seleciona a **pessoa responsável** — o setor vem do cadastro dela e pode ser ajustado. Status vai para `EM_TRATATIVA` e o RNC entra nas pendências do responsável.

Enquanto o RNC estiver em `EM_TRATATIVA`, qualquer RGQ pode **redesignar** para outra pessoa: sai das pendências de quem estava, entra nas do novo, e o log registra quem trocou, quando e para quem. É o que resolve responsável de férias, afastado ou desligado sem ninguém precisar mexer no banco.

### 5.6 Tratativa

Topo: bloco somente leitura com tudo o que o emitente preencheu, incluindo o carimbo de assinatura.

| Campo | Observação |
|---|---|
| Responsável / Setor | Vêm da designação, somente leitura |
| Disposição | **Múltipla escolha:** Correção da Não Conformidade · Devolução ao Fornecedor · Retorno ou Suspensão dos Serviços · Informação ao Cliente · Outro (com campo de texto) |
| Descrição detalhada da disposição | Texto longo, obrigatório |
| Data da resolução | **Selecionável** pelo responsável |
| Assinatura do responsável | Modal de senha (seção 4) |

Ao enviar, vai para `AGUARDANDO_VERIFICACAO`.

### 5.7 Verificação da eficácia (exclusiva do RGQ)

Só renderiza para perfil RGQ e só no status `AGUARDANDO_VERIFICACAO`. Topo com as duas seções anteriores em leitura.

| Campo | Observação |
|---|---|
| Responsável pela Gestão da Qualidade | Usuário logado, somente leitura |
| Data da reinspeção | Selecionável |
| Solução foi adequada? | Sim / Não |
| Nº da RAC | Aparece e vira **obrigatório** quando marcar "Não" |
| Observações | Texto longo |
| Assinatura do RGQ | Modal de senha (seção 4) |

Ao enviar:

- **Sim** → `ENCERRADA_EFICAZ`
- **Não** → `ENCERRADA_INEFICAZ`, com o nº da RAC gravado e exibido em destaque no detalhe e no PDF

Em ambos os casos o RNC está fechado. Tela de confirmação antes do envio deixa claro que a ação é final.

### 5.8 Detalhe do RNC

Documento inteiro em leitura, nas três seções, com carimbos de assinatura, histórico de alterações e botão de exportar PDF. Seções não preenchidas aparecem esmaecidas com o status ("aguardando designação", "aguardando tratativa de *Fulano*").

### 5.9 Gestão de usuários (RGQ)

Listar, criar, editar, inativar, resetar senha, alterar perfil entre **Comum / Líder de setor / RGQ**. Campos: usuário, nome completo, setor, perfil, ativo. Bloqueio de inativar ou rebaixar o último RGQ ativo.

### 5.10 Gestão de setores (RGQ)

Listar, criar, renomear, inativar. Setor com usuários ativos ou RNC em aberto não pode ser inativado sem aviso.

### 5.11 Trocar minha senha

Senha atual + nova + confirmação. Acessível a todos.

---

## 6. Matriz de permissões

| Ação | Quem | Estado exigido |
|---|---|---|
| Abrir RNC | qualquer usuário ativo | — |
| Ver RNC | conforme regra de visibilidade (5.2) | qualquer |
| Designar responsável | RGQ | `ABERTA` |
| Redesignar responsável | RGQ | `EM_TRATATIVA` |
| Preencher tratativa | responsável designado | `EM_TRATATIVA` |
| Verificar eficácia | RGQ | `AGUARDANDO_VERIFICACAO` |
| Cancelar | RGQ (com justificativa) | qualquer não encerrado |
| Editar após assinatura | RGQ (com justificativa, gera log) | qualquer |
| Exportar PDF | quem enxerga o RNC | qualquer |
| Gerir usuários e setores | RGQ | — |

Líder de setor **só ganha visibilidade** — não designa, não verifica, não cancela.

---

## 7. Modelo de dados

```
Setor
  id · nome (único) · ativo · criadoEm

Usuario
  id · username (único) · nome · senhaHash · setorId
  papel (COMUM | LIDER_SETOR | RGQ)
  ativo · precisaTrocarSenha · ultimoLoginEm · criadoEm · atualizadoEm

Rnc
  id · numero ("0001/2026") · ano · sequencial   → único (ano, sequencial)
  status

  ── Emitente ─────────────────────────────────────
  emitenteId · emitenteSetorId · dataAbertura (imutável) · dataOcorrido
  tipos[] · terceiroEnvolvido · descricao · assinadoEmitenteEm

  ── Tratativa ────────────────────────────────────
  responsavelId · responsavelSetorId · designadoPorId · designadoEm
  disposicoes[] · disposicaoOutro · descricaoDisposicao
  dataResolucao · assinadoResponsavelEm

  ── Eficácia ─────────────────────────────────────
  rgqId · dataReinspecao · solucaoAdequada · numeroRac · observacoes
  assinadoRgqEm

  criadoEm · atualizadoEm

LogAuditoria
  id · rncId? · usuarioId · acao · detalhe (jsonb) · ip · criadoEm
```

**Enums:**

- `TipoNaoConformidade`: PRODUTO_SERVICO · PROVEDORES_EXTERNOS · RECLAMACAO_CLIENTES · FALHA_PROCESSOS_INTERNOS
- `Disposicao`: CORRECAO · DEVOLUCAO_FORNECEDOR · RETORNO_SUSPENSAO_SERVICOS · INFORMACAO_CLIENTE · OUTRO
- `StatusRnc`: ABERTA · EM_TRATATIVA · AGUARDANDO_VERIFICACAO · ENCERRADA_EFICAZ · ENCERRADA_INEFICAZ · CANCELADA
- `Papel`: COMUM · LIDER_SETOR · RGQ

**Numeração:** formato `0001/2026`, sequencial reiniciando em janeiro, gerado dentro da transação de criação para evitar buraco ou duplicidade. O número inicial é parâmetro do *seed*.

> ⚠️ **Verificar antes de subir em produção:** se já houver RNC em papel emitidos em 2026, começar do `0001/2026` gera número repetido dentro do mesmo ano — dois registros distintos com a mesma identificação é exatamente o tipo de achado que aparece em auditoria. Duas saídas limpas: iniciar o sequencial no próximo número da série em papel, ou fechar 2026 no papel e começar a série digital em 2027. Como o número inicial é parâmetro, a decisão pode ser tomada no dia da implantação.

**Índices:** `status`, `emitenteId`, `responsavelId`, `emitenteSetorId`, `responsavelSetorId`, `(ano, sequencial)`. A expectativa é de volume crescente, e as consultas de lista sempre filtram por esses campos.

---

## 8. Arquitetura

**Monolito Next.js.** Uma aplicação só, sem camada REST separada — *server actions* no lugar de API. Menos código, um container a menos, menos superfície para quebrar.

```
rnc/
├── apps/
│   └── web/                  Next.js (App Router) — UI + server actions + auth
├── packages/
│   ├── db/                   Prisma: schema, migrations, seed
│   └── core/                 regras de domínio + schemas Zod (validação compartilhada)
├── docker/
│   ├── Dockerfile.web
│   └── compose.yml
└── pnpm-workspace.yaml
```

| Camada | Escolha |
|---|---|
| Front | React + Tailwind + shadcn/ui |
| Auth | Sessão em cookie `httpOnly`, senha com Argon2id |
| Banco | PostgreSQL 16 |
| ORM | Prisma |
| Validação | Zod — mesmos schemas no cliente e no servidor |
| PDF | Geração no servidor, replicando o layout do FOR 004 |

> Por que `packages/core` separado mesmo sendo monolito: as regras de transição de estado e de visibilidade ficam isoladas da UI. Se aparecer integração com ERP ou app, é expor rotas por cima do que já existe — incremento, não reescrita.

### Docker Compose

| Serviço | Função |
|---|---|
| `db` | postgres:16-alpine, volume nomeado, `TZ=America/Sao_Paulo` |
| `web` | aplicação, porta 3000 |
| `proxy` | Caddy ou Nginx — porta 80/443, nome amigável na rede (`rnc.local`) |
| `backup` | `pg_dump` diário para volume + cópia para pasta de rede |

Migrations rodam no start do container `web`.

---

## 9. Requisitos não funcionais

- Rede local apenas, sem exposição à internet.
- Fuso `America/Sao_Paulo`; datas em `dd/mm/aaaa`; interface em pt-BR.
- Sessão expira em 8 horas de inatividade.
- Rate limit no login e no modal de assinatura.
- Log de auditoria imutável: login, criação, designação, redesignação, cada assinatura, edição pós-assinatura, cancelamento, alteração de usuário e de setor.
- **RNC nunca é excluído.** O máximo é `CANCELADA` com justificativa.
- Backup diário automático, com pelo menos uma cópia fora do host do Docker — é o ponto de falha mais provável de um sistema em rede local.
- Interface responsiva (chão de fábrica costuma abrir RNC pelo celular).
- Listas paginadas e ordenáveis desde a v1, assumindo crescimento de volume.

---

## 10. Entrega em fases

| Fase | Conteúdo | Peso |
|---|---|---|
| 1 | Docker + banco + login + assinatura por senha + gestão de usuários e setores (3 perfis) | ~1 semana |
| 2 | Abertura de RNC, listagem com regra de visibilidade, detalhe | ~1 semana |
| 3 | Designação, redesignação, tratativa, modal e filtros de pendências | ~4 dias |
| 4 | Verificação de eficácia, encerramento, log de auditoria | ~3 dias |
| 5 | Exportação em PDF no layout do FOR 004, rotina de backup, ajustes | ~4 dias |

Estimativa para um desenvolvedor, sem contar homologação. Ao final da fase 4 o sistema já substitui o papel; a fase 5 é o que o auditor externo vai pedir.

---

## 11. Premissas assumidas

Decisões tomadas onde o escopo não especificava. Fáceis de mudar, mas vale conferir:

1. **Líder responde por um setor só** — o do cadastro dele. Quem acumula dois setores precisaria de duas contas. Se isso for comum na empresa, vale rever antes da fase 1.
2. **Líder de setor é só leitura ampliada** — não designa nem verifica. Se a ideia era ele distribuir a tratativa dentro do setor, é outra conversa.
3. **RGQ pode verificar a eficácia de RNC que ele mesmo abriu ou tratou.** Bloquear travaria equipe pequena; com vários RGQ cadastrados, a boa prática é outro assinar, e o log deixa visível quem fez o quê.
4. **Cliente/fornecedor é texto livre**, sem cadastro. Vira campo obrigatório quando o tipo marcado for "Provedores Externos" ou "Reclamação de Clientes" — sem isso o campo fica vazio e perde a serventia.
5. **Sem notificação por e-mail.** O sino de pendências depende de a pessoa entrar no sistema. É o primeiro item a adicionar se a fila começar a acumular.

---

## 12. Fora de escopo (v1)

- **Anexos de foto e documento** — entra depois como *migration* aditiva, sem retrabalho. Consequência prática: a descrição escrita é a única evidência do que aconteceu.
- **Prazo / SLA de tratativa** — sem prazo formal nem alerta de atraso. A coluna "Parado há" cobre a maior parte da necessidade.
- **Notificação por e-mail.**
- **RAC** (Relatório de Ação Corretiva) — só o número é referenciado como texto. É o candidato natural a próximo módulo, e o ponto onde o fluxo "sai" do sistema.
- Análise de causa raiz estruturada (5 porquês, Ishikawa) e plano de ação com responsáveis e prazos.
- Indicadores e relatórios gerenciais (reincidência por setor, tempo médio de tratativa, taxa de eficácia).
- Integração com ERP.
- Aplicativo mobile nativo — a interface será responsiva.
- SSO / LDAP / Active Directory.
- Fluxo de aprovação de documentos e controle de versão de formulários.
