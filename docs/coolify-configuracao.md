# Configuração no Coolify — Banco (privado) + Sistema (público)

> Guia prático de **como configurar os dois recursos no Coolify** para o Sistema de
> RNC, partindo de um projeto Coolify já criado. Complementa o runbook completo
> [`deploy-coolify.md`](deploy-coolify.md) (sequência de go-live, firewall, backup),
> e **corrige** um ponto dele: quais variáveis são de **build** e quais são de
> **runtime** — porque três delas, se setadas só em runtime, **não têm efeito**.

## Topologia

Dois recursos no **mesmo Projeto → Environment** (para compartilharem a rede interna):

```
Internet ──HTTPS──> [Traefik do Coolify] ──HTTP :3000──> Recurso "Sistema" (app Next.js)
                                                              │ (rede interna, sem porta pública)
                                                              ▼
                                                         Recurso "Banco" (PostgreSQL 16)
```

- **Só o "Sistema" tem URL pública.** O "Banco" fica **privado**, alcançável só pela rede interna.
- Os dois **precisam estar no mesmo Environment** do Coolify — é o que os coloca na mesma rede Docker e deixa o app achar o banco pelo hostname interno.

---

## Recurso 1 — Banco (PostgreSQL 16, privado)

1. **New Resource → Database → PostgreSQL**, versão **16** (o `pg_dump` do backup recusa servidor de major maior).
2. **NÃO** habilite "Make it publicly available" / porta pública. Deixe **privado**.
3. Na página do banco, em **Connection Details**, copie a **URL interna** (algo como
   `postgres://<user>:<senha>@<host-interno>:5432/<db>`). É essa que o app usa.
   - O `<host-interno>` é o nome de serviço interno que o Coolify gera — **não** é `localhost` nem um IP público.
4. **Backup:** o Coolify tem backup agendado nativo do Postgres (destino S3). Ligue-o **ou** use o
   [`docker/backup/backup-offsite.sh`](../docker/backup/backup-offsite.sh) (pg_dump + cifra `age` + offsite).
   Faça pelo menos um **ensaio de restauração** antes do go-live (backup não testado não existe).

---

## Recurso 2 — Sistema (aplicação Next.js, pública)

### Build
- **New Resource → Application → do repositório Git** (deploy key de leitura).
- **Build Pack: Dockerfile.**
- **Dockerfile Location:** `docker/Dockerfile.web`
- **Base Directory:** `/` (raiz do repo — o `outputFileTracingRoot` do Next aponta para a raiz do monorepo).
- **Ports Exposes:** `3000` (a app escuta em `0.0.0.0:3000`).

### Domínio e HTTPS
- **Domains:** `https://rnc.suaempresa.com.br` (seu FQDN, com `https://`). O Coolify emite o certificado Let's Encrypt.
- Ligue **Force HTTPS** (redirect 80 → 443).
- **HSTS não** precisa de config no Coolify — a app já emite (`next.config.mjs`). Não duplique.

### ⚠️ Fixar o digest da base (o build falha até isso)
O `docker/Dockerfile.web` tem a base pinada com placeholder `@sha256:PREENCHER_NO_GOLIVE` — **o build falha de propósito**. No host da VPS (que tem Docker):
```sh
docker buildx imagetools inspect node:20-alpine --format '{{.Manifest.Digest}}'
```
Troque a linha `FROM node:20-alpine@sha256:...` pelos 64 hex reais e commite (no branch que o Coolify constrói).

---

## Variáveis — a distinção que decide se funciona

O Next lê variáveis em **dois momentos diferentes**. Errar isso faz a configuração de segurança **não pegar sem aviso**.

### A) Runtime — env normal do Coolify (aba *Environment Variables*, sem marcar "Build")
Lidas quando o servidor roda. Mudar = redeploy simples (sem rebuild).

| Var | Valor no VPS | Observação |
|---|---|---|
| `DATABASE_URL` | a **URL interna** do Recurso 1 | `+ ?sslmode=require` só se o banco for externo |
| `SESSION_SECRET` | `openssl rand -hex 32` (≥32 chars, **por ambiente**) | nunca reutilizar entre homolog/prod |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` | **MESMO valor** da Build Variable (tabela B); no runtime o servidor decripta os args das actions. Segredo, por ambiente |
| `SESSION_COOKIE_SECURE` | `true` | Na prática o app **já força `Secure` em produção** (fail-safe por `NODE_ENV`), mas deixe explícito |
| `TZ` | `America/Sao_Paulo` | |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | conforme o Recurso 1 | |
| `RNC_SEQ_INICIAL` / `RAC_SEQ_INICIAL` | `1` / `1` | cutover E10 |
| `SEED_ADMIN_USERNAME` / `SEED_ADMIN_SENHA_TEMPORARIA` | `admin` / senha forte de uso único | só para o seed; inative depois |

### B) Build-time — marcar como **Build Variable** no Coolify **E** declarar `ARG` no Dockerfile
Lidas no `next.config.mjs` (build) e no **middleware Edge** (o Next as **inlina no bundle** durante o build). Setadas só em runtime, **não têm efeito**. Mudar = **redeploy que reconstrói**.

| Var | Valor no VPS | Efeito |
|---|---|---|
| `ALLOWED_ORIGINS` | `https://rnc.suaempresa.com.br` | origens extras aceitas nas server actions (same-origin já é aceita; isto cobre o proxy divergir o Host) |
| `CSP_UPGRADE_INSECURE` | `true` | liga `upgrade-insecure-requests` — correto só no perfil HTTPS |
| `CSP_ENFORCE` | ausente no 1º deploy; `true` depois de validar | vira a CSP de **Report-Only** (só reporta) para **enforced** (bloqueia) |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | 32 bytes base64 (o mesmo da tabela A) | fixa os IDs das server actions entre builds/réplicas; sem ela, redeploy quebra abas abertas com `Failed to find Server Action`. **Marcar TAMBÉM como variável de runtime** |

> **Já está wired no `docker/Dockerfile.web`.** O estágio `builder` declara essas como
> `ARG` (e as expõe como `ENV`) antes do `RUN pnpm --filter @rnc/web build`. Você só precisa,
> **no Coolify, marcá-las como Build Variable** — é o que faz o Coolify passá-las como
> `--build-arg`, casando com os `ARG`. Se **não** marcar como Build Variable, elas não chegam ao
> build e a CSP fica em Report-Only (não bloqueia), com `ALLOWED_ORIGINS` vazio.

---

## Ordem de subida (a ordem importa)

1. **Recurso 1 (Banco)** de pé, privado; copie a URL interna.
2. **Recurso 2 (Sistema):** Dockerfile + base dir + porta 3000 + domínio + Force HTTPS.
3. **Preencha o digest** (o build falha até isso).
4. **Variáveis:** runtime (tabela A) + build-time (tabela B, como Build Variables). Comece **sem** `CSP_ENFORCE` (fica em Report-Only) e **com** `CSP_UPGRADE_INSECURE=true` e `ALLOWED_ORIGINS`.
5. **Deploy.** O `entrypoint.web.sh` roda `prisma migrate deploy` no boot. Confira logs + healthcheck. Abra a URL — deve carregar o `/login` sobre HTTPS.
6. **Seed uma vez** (não há autocadastro): comando one-off no recurso —
   `cd packages/db && pnpm exec prisma db seed` com as envs do cofre — cria o setor "Gestão da Qualidade" e o 1º RGQ. Guarde a senha temporária e **inative** `SEED_ADMIN_SENHA_TEMPORARIA` depois.
7. **Valide o IP da auditoria:** abra uma RNC de uma estação com IP conhecido e confira no
   histórico/`LogAuditoria` que o `ip` gravado é o real (o Traefik anexa o IP verdadeiro no fim
   do `X-Forwarded-For`, que é o que a app lê). Um `X-Forwarded-For` forjado **não** pode aparecer.
   Se aparecer, há mais de um proxy na frente ou a porta 3000 está publicada direto — corrija.
8. **Cortar a CSP para enforced:** navegue por todas as telas com o DevTools aberto (Report-Only
   reporta violações no console). Sem violação de script legítimo → set `CSP_ENFORCE=true` (Build
   Variable) e **redeploy** (reconstrói). Rollback é remover a variável e redeployar.

---

## Checklist

```
[ ] Banco e Sistema no MESMO Environment (rede interna compartilhada)
[ ] Banco privado — sem porta pública; DATABASE_URL usa o host interno
[ ] Firewall do host: só 22/80/443; Postgres e painel do Coolify nunca públicos (ver deploy-coolify.md)
[ ] Dockerfile: digest real preenchido (os ARGs de build-time já estão no Dockerfile)
[ ] Runtime vars setadas (SESSION_SECRET forte, SESSION_COOKIE_SECURE=true, DATABASE_URL, TZ, seq, seed)
[ ] Build vars marcadas como Build Variable (ALLOWED_ORIGINS, CSP_UPGRADE_INSECURE; CSP_ENFORCE depois)
[ ] NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: MESMO valor como Build Variable E como var de runtime (estabiliza IDs das actions)
[ ] Domínio + Force HTTPS + cert Let's Encrypt OK (cadeado no navegador)
[ ] Deploy OK: migrations aplicadas, /login sobre HTTPS, cookie __Host-rnc_sessao com Secure
[ ] Seed rodado uma vez; senha temporária guardada; SEED_ADMIN_SENHA_TEMPORARIA inativada
[ ] IP da auditoria validado fim-a-fim
[ ] CSP virada para enforced após observar Report-Only
[ ] Backup do banco agendado + ensaio de restauração feito
```
