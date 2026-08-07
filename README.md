# Sistema de RNC + RAC

Digitaliza dois formulários da qualidade da Infinity System, substituindo o papel:

| | **RNC** — FOR 004 | **RAC** — FOR 005 |
|---|---|---|
| Trata de | A não conformidade e a **contenção** | A **causa raiz** e a ação que evita a reincidência |
| Analogia | Estancar o sangramento | Descobrir e tratar a doença |
| ISO 9001 | 8.7 — saída não conforme | 10.2 — ação corretiva |
| Quem abre | Qualquer colaborador cadastrado | Só o RGQ |

Os dois são **independentes**: um RAC não precisa de um RNC para existir, e um RNC
encerra sem RAC. Quando a verificação de eficácia do RNC reprova, o sistema oferece
abrir um RAC já vinculado — é o único ponto em que os ciclos se encontram.

O objetivo é rastreabilidade compatível com os requisitos de informação documentada
da ISO 9001, com assinatura eletrônica e log de auditoria imutável. **Não** é um
módulo de qualidade completo.

---

## Estado

O desenvolvimento das duas versões está concluído e commitado:

- **v1.0** — ciclo do RNC, da abertura à verificação de eficácia (E1–E9).
- **v1.5** — módulo RAC, com o vínculo de volta ao RNC (E11–E12).
- **E10 — implantação** — código, infraestrutura e documentos entregues, já
  endurecidos para exposição pública (T10.5). Falta a execução no servidor: o
  go-live em si.

O progresso item a item vive em [backlog-sistema-rnc.md](backlog-sistema-rnc.md),
que é a fonte de verdade — `✅` só marca o que entrou em commit.

---

## Ciclo de vida

Todo caminho termina em estado fechado. **Não existe reabertura**, nos dois
documentos, e campo assinado não é mais editável.

```
RNC   ABERTA ──► EM_TRATATIVA ──► AGUARDANDO_VERIFICACAO ──┬─► ENCERRADA_EFICAZ
        │                                                  └─► ENCERRADA_INEFICAZ ──► (abre RAC)
        └──► CANCELADA

RAC   ABERTO ──► EM_TRATAMENTO ──► AGUARDANDO_VERIFICACAO ──┬─► ENCERRADO_EFICAZ
        │                                                   └─► ENCERRADO_INEFICAZ ──► (nova ação encadeada)
        └──► CANCELADO
```

Três perfis de acesso: **Comum** (enxerga os documentos em que aparece
pessoalmente), **Líder de setor** (tudo do comum, mais o que envolve o seu setor) e
**RGQ** (enxerga tudo, designa, verifica, encerra, cancela e administra cadastros).

---

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind 4 + shadcn/ui ·
Prisma 6 · PostgreSQL 16 · Zod 3 · Vitest 2 · Argon2id (`@node-rs/argon2`) ·
`@react-pdf/renderer` · Docker Compose + Caddy (LAN) ou Coolify + Traefik (VPS).

Sem framework de autenticação de terceiros: a sessão é um cookie `httpOnly`
assinado com HMAC-SHA256, verificado no middleware (Edge) e reconferido no banco a
cada request.

---

## Estrutura

```
apps/web/            Next.js — telas, server actions, sessão, PDF
  app/(auth)/          login e troca de senha
  app/(app)/           rnc · rac · usuarios · setores
  app/actions/         server actions (a única porta de escrita)
  lib/                 consultas, visibilidade aplicada, FOR 004/005, formatação
packages/core/       domínio puro — sem I/O, sem Prisma, sem React
  estado/ estado-rac/  máquinas de estados
  visibilidade/ …      quem enxerga o quê
  schemas/             Zod compartilhado cliente/servidor
  numeracao/ assinatura/ auditoria/ pendencias/
packages/db/         Prisma — schema, 5 migrations, seed, numeração transacional
docker/              compose, Dockerfile, Caddyfile, scripts de backup
docs/                documentos humanos: deploy, backup, homologação, treinamento
.claude/commands/    reference docs do projeto (rnc-core, rnc-db, rnc-web)
```

A regra de dependência é de mão única: `web → db → core`. `packages/core` não
importa Prisma nem React, e é onde mora toda regra que não pode divergir entre as
duas pontas.

---

## Desenvolvimento

**Pré-requisitos:** Node ≥ 20, pnpm 9.15, PostgreSQL 16 acessível em
`localhost:5432`.

```bash
pnpm install
cp .env.example .env          # ajuste DATABASE_URL e SESSION_SECRET
pnpm --filter @rnc/db prisma:migrate
pnpm db:seed                  # cria o setor da Qualidade e o primeiro RGQ
pnpm dev                      # http://localhost:3000
```

O login é o `SEED_ADMIN_USERNAME` (`admin`) com a `SEED_ADMIN_SENHA_TEMPORARIA` do
`.env`; a troca de senha é forçada no primeiro acesso.

| Comando | O que faz |
|---|---|
| `pnpm dev` | Sobe a aplicação em modo desenvolvimento |
| `pnpm test` | Roda os testes dos três pacotes |
| `pnpm test:coverage` | Cobertura agregada do monorepo |
| `pnpm typecheck` | `tsc --noEmit` em todos os pacotes |
| `pnpm lint` / `pnpm format` | ESLint / Prettier |
| `pnpm db:reset` | Dropa o banco, reaplica as migrations e reexecuta o seed |
| `pnpm --filter @rnc/db prisma:studio` | Prisma Studio |

O `.env` da raiz é a única fonte de configuração — cada pacote o carrega via
`dotenv-cli`, e ele **não** é versionado nem entra na imagem Docker.

---

## Produção

Dois perfis suportados. Escolha **um** — eles convivem, mas não se misturam.

| | **VPS pública** | **LAN Windows** |
|---|---|---|
| Frente | Coolify + Traefik, HTTPS com certificado e domínio | Caddy, HTTP simples em `http://<ip>:8091` |
| Quando | Acesso pela internet | Rede interna, sem domínio nem certificado |
| Endurecimento | Cookie `Secure` + `__Host-`, CSP enforced, `upgrade-insecure-requests`, `ALLOWED_ORIGINS` | Deliberadamente desligado — os defaults são os corretos para HTTP same-origin |
| Runbook | [docs/deploy-coolify.md](docs/deploy-coolify.md) | [docs/runbook-implantacao.md](docs/runbook-implantacao.md) |

**A premissa atual é a VPS pública**, decidida em 27/07/2026 revisando a escolha
original de rede local. O perfil LAN não foi descontinuado.

No perfil LAN, os dois comandos que sobem o sistema:

```bash
# a partir da raiz do repositório
docker compose --env-file .env -f docker/compose.yml up -d --build

# carga inicial — uma vez, no cutover, e sai
docker compose --env-file .env -f docker/compose.yml --profile seed run --rm seed
```

**Não suba pela primeira vez só com isto.** O procedimento completo — pré-voo,
`.env` de produção campo a campo, geração dos segredos, verificação, backup,
rollback e o que fazer se a senha do admin se perder — está no runbook do perfil.

No perfil VPS não há `docker compose` na sua mão: quem constrói e sobe é o
Coolify, e as variáveis vivem no cofre dele. Quais são de **build** e quais são
de **runtime** está em [docs/coolify-configuracao.md](docs/coolify-configuracao.md)
— três delas não têm efeito se ficarem só no runtime, e
`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` precisa ser a **mesma** nos dois, senão todo
redeploy quebra as abas abertas com "Failed to find Server Action".

O Compose **recusa subir** sem `POSTGRES_PASSWORD`, `SESSION_SECRET` e
`BACKUP_DIR_HOST`. É de propósito: são as variáveis que, ficando no default,
subiriam produção insegura ou gravando o backup no lugar errado.

As migrations são aplicadas no boot do contêiner `web` (`prisma migrate deploy`).
O seed roda separado, por profile, para não acoplar a criação da credencial de
admin ao start.

---

## Documentação

| Documento | Para quem | O que responde |
|---|---|---|
| [escopo-sistema-rnc.md](escopo-sistema-rnc.md) | Todos | O "como" do RNC — fonte de verdade do FOR 004 |
| [escopo-modulo-rac.md](escopo-modulo-rac.md) | Todos | O "como" do RAC — fonte de verdade do FOR 005 |
| [backlog-sistema-rnc.md](backlog-sistema-rnc.md) | Todos | O que está feito e o que falta |
| [docs/deploy-coolify.md](docs/deploy-coolify.md) | Quem sobe o sistema | Perfil **VPS pública**: Coolify, Traefik, HTTPS, firewall, backup offsite |
| [docs/coolify-configuracao.md](docs/coolify-configuracao.md) | Quem sobe o sistema | Os dois recursos no Coolify e quais variáveis são de **build** |
| [docs/runbook-implantacao.md](docs/runbook-implantacao.md) | Quem sobe o sistema | Perfil **LAN**: subir no servidor, do pré-voo ao primeiro login |
| [docs/operacao-backup.md](docs/operacao-backup.md) | Quem opera | Backup, alarme e **ensaio de restauração** |
| [docs/roteiro-homologacao.md](docs/roteiro-homologacao.md) | RGQ | Validar os dois fluxos nos três perfis antes de liberar |
| [docs/conferencia-for-004.md](docs/conferencia-for-004.md) · [for-005](docs/conferencia-for-005.md) | RGQ / auditoria | Conferência do PDF contra o papel, com o aceite |
| [docs/treinamento/](docs/treinamento/) | Usuários | Um guia de uma folha por papel (+ versão para imprimir) |
| [.claude/commands/rnc-{core,db,web}.md](.claude/commands/) | Quem programa | Reference docs: convenções, contratos e armadilhas de cada pacote |

Os reference docs em `.claude/commands/` são leitura obrigatória antes de mexer em
qualquer pacote — é onde estão as decisões e o motivo delas.

---

## Regras que não se quebram

Estas não são preferências de estilo. Quebrá-las corrompe registro que a empresa
precisa apresentar a auditor externo:

- **Toda consulta de RNC/RAC aplica a regra de visibilidade.** Sem exceção,
  inclusive acesso por URL direta. A regra mora em `packages/core`, nunca inline.
- **Campo assinado não volta a ser editável.** No RNC, correção pós-assinatura é do
  RGQ, com justificativa e registro. No RAC, **não existe** correção pós-assinatura.
- **Usuário e setor não são excluídos, são inativados.** Delete físico quebraria o
  histórico dos documentos já registrados.
- **`LogAuditoria` é append-only**, garantido por trigger no banco — não só por
  convenção de código. O log entra na mesma transação da escrita que ele registra.
- **A numeração é gerada dentro da transação de criação**, com trava por série
  (RNC e RAC usam chaves distintas para não serializar uma contra a outra). O
  número, uma vez gravado, é imutável.
- **O sistema nunca fica sem RGQ ativo.** Inativar ou rebaixar o último é bloqueado.
- **`migrate dev` nunca no servidor.** Em produção só `migrate deploy`, aplicado
  pelo entrypoint. `migrate dev` gera migration nova e pode exigir reset — num banco
  com documentos assinados, isso é perda de registro sem desfazer.
- **`packages/core` não importa Prisma nem React.** É o que mantém a regra testável
  sem banco e idêntica nas duas pontas.

---

## Problemas comuns

**`pnpm install` falha com EPERM no `prisma generate` (Windows).** O servidor de
desenvolvimento mantém a engine do Prisma aberta e o arquivo não pode ser
substituído. Pare o `pnpm dev` antes de instalar.

**Login não funciona e não aparece erro nenhum.** `SESSION_COOKIE_SECURE="true"`
sobre HTTP: o navegador descarta o cookie em silêncio. Em rede local sem HTTPS ele
fica `false` — é a configuração correta, não pendência.

**Container `proxy` em loop de restart no Windows.** A porta escolhida está tomada,
provavelmente reservada pelo `http.sys`. Confira com
`netsh interface ipv4 show excludedportrange protocol=tcp` e ajuste `APP_PORT`.

**Tudo `Up` no `docker compose ps` e mesmo assim ninguém entra.** Confira se o
`Caddyfile` continua com o endereço curinga `:80`. Um bloco de site nomeado vira
matcher de host e devolve 404 de corpo vazio para a aplicação inteira, `/login`
incluído.

---

## Licença e contribuições

O código está sob a licença [MIT](LICENSE): use, copie, modifique e distribua à
vontade, inclusive comercialmente, mantendo o aviso de copyright. Sem garantia de
espécie alguma — quem sobe uma instância responde por ela.

Este é um sistema interno, publicado como referência. **Issues e pull requests
não são acompanhados** — não há equipe para revisar, e o roadmap responde à
qualidade da Infinity System, não ao repositório. Se algo aqui te serve, faça um
fork e siga o seu caminho; não é preciso pedir permissão.

A exceção é **falha de segurança**, que tem canal próprio e privado:
[SECURITY.md](SECURITY.md).
