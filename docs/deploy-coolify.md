# Deploy em VPS pública com Coolify + HTTPS — runbook (T10.5 · Fase F)

> **Fonte de verdade do perfil VPS público.** Este runbook cobre a publicação do
> Sistema de RNC numa **VPS exposta à internet**, atrás de **Coolify + Traefik +
> HTTPS**. É a premissa revisada da T10.5 (27/07/2026), que convive com o **perfil
> LAN Windows/Docker Desktop** (HTTP simples, IP:porta) descrito em
> [`runbook-implantacao.md`](runbook-implantacao.md) e no `docker/compose.yml`.
> Os dois perfis coexistem — este documento **não** substitui aquele; escolha um.
>
> **Diferença que muda tudo:** aqui há domínio, certificado e HTTPS de verdade, e
> a app fica exposta. Isso liga o endurecimento da Fase E (cookie `Secure` +
> `__Host-`, CSP enforced, `upgrade-insecure-requests`, `ALLOWED_ORIGINS`) que no
> LAN fica deliberadamente desligado.

Ordem importa. Não pule etapas nem antecipe o passo 12 (`SESSION_COOKIE_SECURE`)
— sobre HTTP o cookie `Secure` some em silêncio e o login para sem mensagem.

---

## 0. Pré-requisitos

- Uma VPS Linux (2 vCPU / 4 GB bastam para o volume desta app), acesso `root`/sudo.
- Um **FQDN** apontando (registro A/AAAA) para o IP da VPS — ex.: `rnc.suaempresa.com.br`.
- Uma máquina com **Docker** para obter o digest da imagem base (passo 4). A
  máquina de desenvolvimento do time **não tem Docker**; use o próprio host da VPS.
- Uma chave pública **`age`** para cifrar o backup offsite (passo 14). A **privada
  fica FORA da VPS** (num cofre de senhas / HSM), senão o backup cifrado protege
  contra roubo de disco mas não contra invasão do próprio servidor.

---

## 1. Firewall de host (antes de tudo)

O firewall do host é a primeira barreira — não confie só nas portas que o Docker
publica.

```sh
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp        # SSH (restrinja à sua faixa se possível)
ufw allow 80/tcp        # HTTP (só para o Let's Encrypt e o redirect → 443)
ufw allow 443/tcp       # HTTPS
ufw enable
```

- **O Postgres (5432) NUNCA é liberado.** Ele só é alcançável pela rede interna do
  Docker/Coolify. Publicar a porta do banco é o erro que torna a imutabilidade da
  `LogAuditoria` (§9) falsa na prática — qualquer um na internet escreveria nela.
- O Coolify usa 8000 para o próprio painel; libere-a **só** para a sua faixa de
  administração, ou acesse o painel por túnel SSH.

---

## 2. Instalar o Coolify

```sh
curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
```

Acesse o painel, crie o usuário admin e conclua o onboarding. Mantenha o Coolify
atualizado — ele é a porta de administração da VPS.

---

## 3. Criar o projeto e conectar o repositório

- No Coolify: **New Project → Environment (production)**.
- **New Resource → Application → do repositório Git** (deploy key de leitura).
- **Build Pack: Dockerfile**, apontando para **`docker/Dockerfile.web`**.
  O Coolify constrói a imagem a partir dele no deploy — é por isso que o gate de
  supply chain (`pnpm audit`) vive no **CI** (`.github/workflows/ci.yml`),
  protegendo o *merge*, e não no build.
- **Base directory:** a raiz do repositório (o `outputFileTracingRoot` do Next
  aponta para a raiz do monorepo).

---

## 4. Fixar a base por digest

O `docker/Dockerfile.web` vem com a base **pinada por digest**, mas com um
**placeholder** (`@sha256:PREENCHER_NO_GOLIVE`) — a máquina de dev não tem Docker e
um digest fabricado seria pior que o placeholder honesto. **O build falha de
propósito** até você preencher. No host da VPS:

```sh
docker pull node:20-alpine
docker buildx imagetools inspect node:20-alpine --format '{{.Manifest.Digest}}'
# alternativa: docker inspect --format='{{index .RepoDigests 0}}' node:20-alpine
```

Copie os 64 hex e troque a linha `FROM` do Dockerfile:

```dockerfile
FROM node:20-alpine@sha256:<digest_real_de_64_hex> AS base
```

Commit essa mudança (ou aplique no fork que o Coolify constrói). Reavalie o digest
quando quiser subir para um Node novo — pinar por digest é o que impede que
`docker pull` traga silenciosamente outra imagem amanhã.

---

## 5. Postgres privado

Provisione o banco **na rede interna**, sem porta pública:

- **Opção A (recomendada):** um recurso **PostgreSQL 16** do próprio Coolify, na
  mesma rede do app. O Coolify gera as credenciais; o app o alcança pelo hostname
  interno do serviço.
- **Opção B:** um Postgres gerenciado externo. Aí o `DATABASE_URL` precisa de
  **`?sslmode=require`** (a conexão sai da VPS).

Em qualquer caso, **major 16** (o `pg_dump` do backup recusa servidor de major
maior — ver passo 14).

---

## 6. Variáveis de ambiente do perfil VPS (cofre do Coolify)

Defina no cofre de variáveis do recurso (nunca no repositório). Perfil VPS público:

| Var | Valor no VPS | Observação |
|---|---|---|
| `DATABASE_URL` | `postgresql://user:senha@<host-interno>:5432/rnc?schema=public` | `+ &sslmode=require` (ou `?sslmode=require`) **se o DB for externo** (passo 5B). |
| `SESSION_SECRET` | aleatório forte, **≥ 32 chars**, **por ambiente** | `openssl rand -hex 32`. Nunca reutilizar entre ambientes; trocar invalida sessões. |
| `SESSION_COOKIE_SECURE` | `true` — **só depois** do HTTPS de pé (passo 12) | Sobre HTTP, `Secure` descarta o cookie em silêncio. |
| `ALLOWED_ORIGINS` | `https://rnc.suaempresa.com.br` | Origem pública das server actions (CSV). Same-origin já é aceita; isto cobre o caso do proxy divergir o `Host`. |
| `CSP_ENFORCE` | ausente no 1º deploy; `true` no passo 13 | Default = Report-Only. Ligue só após validar (sem violação de inline script legítimo). |
| `CSP_UPGRADE_INSECURE` | `true` | Liga `upgrade-insecure-requests` — correto **só** no perfil HTTPS. Gate próprio, não deriva de `NODE_ENV`. |
| `TZ` | `America/Sao_Paulo` | §9. |
| `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` | conforme o passo 5 | Senha forte; o banco é privado, mas não é detalhe. |
| `RNC_SEQ_INICIAL` / `RAC_SEQ_INICIAL` | `1` / `1` | Cutover decidido (E10 · T10.3). |
| `SEED_ADMIN_USERNAME` / `SEED_ADMIN_SENHA_TEMPORARIA` | `admin` / senha forte de uso único | Só para o seed do passo 11; o admin troca no 1º login. |

> No **LAN** essas três de segurança (`CSP_ENFORCE`, `CSP_UPGRADE_INSECURE`,
> `ALLOWED_ORIGINS`) ficam **ausentes** — os defaults (Report-Only, sem upgrade,
> origens vazias) são os corretos para HTTP same-origin. Ver `.env.example`.
>
> **⚠️ Essas três são de BUILD-TIME, não de runtime.** O `next.config.mjs` e o
> middleware Edge as inlinam durante o build, então setá-las só como env de runtime
> **não tem efeito** (a CSP ficaria em Report-Only para sempre). No Coolify, marque-as
> como **Build Variable** — o `docker/Dockerfile.web` já as declara como `ARG` no
> estágio `builder`. Mudá-las exige **redeploy que reconstrói** a imagem. As demais
> variáveis desta tabela são de runtime normal. Ver `docs/coolify-configuracao.md`.

---

## 7. FQDN + Force HTTPS (Traefik)

- No recurso, defina o **domínio** `https://rnc.suaempresa.com.br`. O Coolify gera
  o certificado **Let's Encrypt** e as labels do Traefik.
- Ligue **Force HTTPS** (redirect 80 → 443).
- Deixe o Traefik encaminhar para a porta **3000** do contêiner (a app escuta lá).

---

## 8. HSTS fica na aplicação (não duplicar)

O `next.config.mjs` já emite `Strict-Transport-Security` (2 anos, `includeSubDomains`,
**sem `preload`**). **Não** adicione um middleware de HSTS no Traefik — dois HSTS
divergentes é fonte de dor de cabeça, e o da app é o que o time controla no código.
O HSTS só passa a valer quando o passo 7 estiver de pé (o navegador ignora HSTS por
HTTP).

---

## 9. Buffering e timeouts do Traefik (para o PDF)

A exportação do FOR 004/005 renderiza no servidor (`@react-pdf` + Yoga/WASM) e pode
levar alguns segundos sob carga (há um semáforo de 3 renders simultâneos). Garanta
que o Traefik **não corta** a resposta:

- Mantenha o **response buffering** padrão (não force streaming/`flush` agressivo).
- Suba os timeouts de resposta se o padrão for curto (ex.: `responseHeaderTimeout`
  e o read/write timeout do entrypoint) para além do maior render esperado.

> `renderToStream` foi **avaliado e descartado** (ver `rnc-web.md`): manter
> `renderToBuffer` é o que impede um cliente lento (slowloris) de segurar as vagas
> do semáforo. As rotas de PDF **não mudam**.

---

## 10. `forwardedHeaders` e o contrato do IP

- Deixe o Traefik no **default de `forwardedHeaders`** (ele **anexa** o IP do peer
  ao FINAL do `X-Forwarded-For`). **Não** configure a app para confiar no primeiro
  endereço.
- O `lib/auditoria.ts` lê o **último** endereço do `X-Forwarded-For` (contrato do
  1º ciclo, Fase B) — que com **exatamente um** hop confiável (o Traefik) é o IP
  verdadeiro.
- **Validação fim-a-fim (faça no deploy):** abra uma RNC de uma estação com IP
  conhecido e confira no histórico/`LogAuditoria` que o `ip` gravado é o IP real
  do cliente, e não um valor forjável. Uma estação que envie
  `X-Forwarded-For: 1.2.3.4` **não** pode aparecer no log — o Traefik anexa o real
  depois. Se aparecer, há mais de um hop ou a porta do `web` está publicada direto:
  corrija antes de ir ao ar.

---

## 11. Primeiro deploy + migrations

- **Deploy** pelo Coolify. O `entrypoint.web.sh` roda **`prisma migrate deploy`** no
  boot (só aplica migrations versionadas — nunca gera, nunca reseta).
- Confira os logs: migrations aplicadas, servidor `standalone` no ar, healthcheck
  verde.

---

## 12. Seed (uma vez, no cutover)

Não há autocadastro (§2): o primeiro RGQ nasce do seed. Rode-o **uma vez**:

```sh
# No host da VPS, contra a stack do Coolify (ajuste nomes de arquivo/serviço):
docker compose --env-file .env -f docker/compose.yml --profile seed run --rm seed
```

Se o deploy é 100% Coolify (sem compose próprio), rode o estágio `seeder` como um
comando one-off no ambiente do recurso (`pnpm exec prisma db seed` no diretório
`packages/db`, com as envs do cofre). Guarde a `SEED_ADMIN_SENHA_TEMPORARIA` até o
primeiro login e **inative** essa variável depois.

Cadastro dos setores e usuários reais: siga o [runbook de implantação](runbook-implantacao.md)
(a parte de cutover vale para os dois perfis).

---

## 13. Virar `SESSION_COOKIE_SECURE=true` (só agora)

Com o HTTPS do passo 7 confirmado (cadeado no navegador, redirect 80→443
funcionando):

1. `SESSION_COOKIE_SECURE=true` no cofre e **redeploy** do `web`.
2. Confirme que o cookie de sessão passou a vir com `Secure` e nome `__Host-rnc_sessao`
   (DevTools → Application → Cookies).
3. Se o login parar de funcionar, o HTTPS não estava realmente de pé — reverta a
   variável, conserte o proxy, tente de novo. **Ordem: HTTPS primeiro, variável depois.**

`CSP_UPGRADE_INSECURE=true` (passo 6) já deve estar ligado aqui.

---

## 14. Ligar a CSP enforced (`CSP_ENFORCE=true`)

A CSP sobe em **Report-Only** por padrão (o navegador só reporta). Antes de bloquear:

1. Navegue por todas as telas com o DevTools aberto e o Report-Only ativo; confirme
   que **nenhum inline script legítimo** do App Router é acusado (o mecanismo de
   nonce cobre os scripts do Next).
2. Só então `CSP_ENFORCE=true` (como **Build Variable**) e **redeploy — que
   RECONSTRÓI a imagem**. Não é um flip de runtime: a leitura é inlinada no build do
   middleware Edge (ver `lib/csp.ts` e o `ARG` no `docker/Dockerfile.web`). O header de
   resposta passa a ser `Content-Security-Policy` (enforcing). Rollback é remover/`false`
   a Build Variable e redeployar.

---

## 15. Backup offsite + ensaio de restauração

- Agende o [`docker/backup/backup-offsite.sh`](../docker/backup/backup-offsite.sh)
  (diário): `pg_dump --format=custom` **validado** (piso de tamanho, `pg_restore
  --list`, as 6 tabelas) → cifra **`age`** (chave PÚBLICA `AGE_RECIPIENT`; a privada
  fica **FORA** da VPS) → envia para **S3/objeto** (rclone/aws) com retenção.
- **O backup que nunca foi restaurado não existe.** Faça o **ensaio**: baixe o
  último objeto, decifre com a chave privada (na sua máquina, não na VPS), e
  `pg_restore` num banco **descartável** — nunca por cima de produção. Procedimento
  espelha `docs/operacao-backup.md` (Parte 4).

---

## Depois do go-live

- **Monitoramento:** healthcheck do Coolify + alerta de restart; acompanhe os logs
  do `web` e do Traefik.
- **CI:** todo PR passa por `typecheck` + testes + `pnpm audit --prod --audit-level=high`
  (`.github/workflows/ci.yml`) antes do merge — é o que segura uma regressão de
  dependência (ex.: `next` abaixo do piso do CVE-2025-29927) antes de virar deploy.
- **Segredos:** `SESSION_SECRET`, senha do Postgres e a chave `age` privada moram no
  cofre / gerenciador de senhas, nunca no repositório.
