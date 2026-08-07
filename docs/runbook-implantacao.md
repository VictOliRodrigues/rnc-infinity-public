# Runbook de implantação — Sistema de RNC + RAC

**Referência:** Escopo v1.0 (FOR 004 — VER 01) §8 e §9 · Escopo v1.5 — Módulo RAC (FOR 005 — Ver.01)
**Épica:** E10 — Operação e implantação (T10.2 · T10.3)
**Ambiente:** servidor da empresa, Windows Pro + Docker Desktop, IP fixo, ligado 24/7
**Acesso:** `http://<ip-do-servidor>:8091` — HTTP simples, rede local, sem domínio

> **Perfil LAN.** Este runbook cobre a implantação em **rede local** (Windows Pro +
> Docker Desktop, HTTP, IP:porta) — o perfil da E10. Para publicar na **VPS pública
> com Coolify + HTTPS**, siga [`deploy-coolify.md`](deploy-coolify.md) — é a fonte de
> verdade daquele perfil. A parte de **cutover** deste documento (cadastro de setores
> e usuários reais no primeiro login) vale para os dois perfis.

Este é **o** documento a seguir no dia da virada, de cima para baixo. Cada passo
traz o comando e **o que você deve ver** se ele deu certo. Um passo que não
produz a saída esperada não é um passo a repetir mais forte: é um passo a
investigar antes de seguir.

> Todos os comandos rodam no **PowerShell**, a partir da **raiz do repositório**
> no servidor. O `--env-file .env` não é opcional — sem ele o Compose não
> encontra as variáveis e recusa subir.

---

## Parte 0 — Pré-voo

Antes de copiar qualquer arquivo. Cinco minutos aqui evitam a tarde inteira
depois.

### 0.1 O que precisa estar instalado

- [ ] **Docker Desktop** rodando (ícone na bandeja, sem aviso de erro)
- [ ] O repositório copiado para o servidor (ex.: `C:\rnc\rnc-infinity`)

Não é preciso Node, pnpm nem PostgreSQL no servidor. **É de propósito:** tudo o
que roda, roda em contêiner — inclusive a carga inicial.

```powershell
docker version
docker compose version
```

### 0.2 O IP do servidor

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' } | Select-Object IPAddress, InterfaceAlias
```

Anote o IP. É ele que vai nos guias de treinamento e no atalho das estações.
**Confirme que é fixo** (reserva no DHCP ou configuração estática) — se o IP
mudar, o endereço muda para todo mundo de uma vez.

### 0.3 A porta 8091 está livre

```powershell
Get-NetTCPConnection -LocalPort 8091 -ErrorAction SilentlyContinue
netstat -ano | Select-String ":8091"
```

Nada listado = livre. Confira também as faixas que o Windows reserva para si:

```powershell
netsh interface ipv4 show excludedportrange protocol=tcp
```

Se 8091 cair dentro de uma faixa reservada, escolha outra porta e ajuste
`APP_PORT` no `.env` — não brigue com o `http.sys`.

> **Por que não a porta 80.** No Windows ela costuma estar reservada pelo
> `http.sys` (IIS/W3SVC, WinRM, Web Deploy). O bind falha, o contêiner `proxy`
> entra em loop de restart, e como o acesso é por IP:porta de qualquer jeito,
> disputar a 80 não traria ganho nenhum.

### 0.4 Firewall e perfil de rede

O Windows só aceita conexão de outras máquinas se o perfil da rede for
**Particular/Domínio**. Em **Pública** ele bloqueia tudo, e o sintoma é cruel: o
sistema abre no próprio servidor e não abre em lugar nenhum.

```powershell
Get-NetConnectionProfile
```

Se aparecer `Public`, mude (ajuste `-InterfaceAlias` para a sua placa):

```powershell
Set-NetConnectionProfile -InterfaceAlias "Ethernet" -NetworkCategory Private
```

Libere a porta:

```powershell
New-NetFirewallRule -DisplayName "Sistema RNC (8091)" -Direction Inbound -Protocol TCP -LocalPort 8091 -Action Allow -Profile Private,Domain
```

### 0.5 A pasta de backup

```powershell
New-Item -ItemType Directory -Force C:\rnc\backups
```

Crie **antes** do primeiro `up`: o bind mount não cria a pasta, e o Compose
recusa subir sem a variável `BACKUP_DIR_HOST`. No Docker Desktop, confirme que
o disco `C:` está compartilhado (Settings → Resources → File sharing).

### 0.6 O volume está limpo

Se este servidor já rodou testes, o banco antigo ainda está lá — e a numeração
sairia continuando a série de teste.

```powershell
docker volume ls | Select-String "rnc_pgdata"
```

Se existir e **não houver nenhum documento real ainda**:

```powershell
docker compose --env-file .env -f docker/compose.yml down -v
```

> ⚠️ `down -v` **apaga o banco**. Depois do primeiro RNC ou RAC real, este
> comando deixa de ser reversível — veja "Rollback".

---

## Parte 1 — O `.env` de produção

Copie o modelo e edite:

```powershell
Copy-Item .env.example .env
notepad .env
```

O `.env` **não é versionado** e **não entra na imagem** (está no
`.dockerignore`). Os segredos nascem e ficam neste arquivo, no servidor.

### Campo a campo

| Variável | Valor | Observação |
|---|---|---|
| `DATABASE_URL` | deixe como está | Só vale para desenvolvimento; **dentro do Docker o Compose monta a URL sozinho**, apontando para o host `db`. |
| `TZ` | `America/Sao_Paulo` | Não mude. |
| `SESSION_SECRET` | **gere** (abaixo) | Trocar depois invalida todas as sessões abertas — todo mundo cai para a tela de login. |
| `SESSION_COOKIE_SECURE` | `false` | Decisão da T10.2: HTTP simples. **Não vire `true` sem HTTPS** — o navegador passa a descartar o cookie em silêncio e o login para de funcionar sem mensagem de erro. |
| `RNC_SEQ_INICIAL` | `1` | Decidido: a série do papel é `1, 2, 3` e a do sistema é `0001/2026` — formatos diferentes, sem duplicação de identificação. |
| `RAC_SEQ_INICIAL` | `1` | Mesma decisão. |
| `SEED_ADMIN_USERNAME` | `admin` | |
| `SEED_ADMIN_SENHA_TEMPORARIA` | **gere** (abaixo) | Usada uma vez, no primeiro login. O sistema força a troca. |
| `POSTGRES_USER` | `rnc` | |
| `POSTGRES_PASSWORD` | **gere** (abaixo) | O Compose **recusa subir** sem ela. |
| `POSTGRES_DB` | `rnc` | |
| `APP_PORT` | `8091` | A porta conferida no passo 0.3. |
| `BACKUP_DIR_HOST` | `C:/rnc/backups` | **Barra normal**, mesmo no Windows. A pasta do passo 0.5. |
| `BACKUP_HORA` | `01:00` | |
| `BACKUP_RETENCAO_DIAS` | `30` | |
| `BACKUP_TAMANHO_MINIMO_BYTES` | `20480` | |

### Gerando os três segredos

```powershell
# SESSION_SECRET — 64 caracteres hex
-join ((1..32) | % { '{0:x2}' -f (Get-Random -Max 256) })

# POSTGRES_PASSWORD — 24 caracteres
-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | % {[char]$_})

# SEED_ADMIN_SENHA_TEMPORARIA — 16 caracteres
-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 16 | % {[char]$_})
```

Cole cada um no `.env`. **Guarde o `.env` junto do backup** — sem ele, um dump
restaurado não abre sessão nenhuma (o `SESSION_SECRET` foi embora) e o banco não
aceita conexão (a senha foi embora). Ver `docs/operacao-backup.md`.

---

## Parte 2 — Subir

```powershell
docker compose --env-file .env -f docker/compose.yml up -d --build
```

A primeira execução baixa imagens e compila a aplicação: **de 5 a 15 minutos**.
Depois, segundos.

### O que você deve ver

```powershell
docker compose --env-file .env -f docker/compose.yml ps
```

| Serviço | Estado esperado |
|---|---|
| `rnc-db-1` | `Up (healthy)` |
| `rnc-web-1` | `Up (healthy)` — pode levar até 90s na primeira subida |
| `rnc-proxy-1` | `Up` |
| `rnc-backup-1` | `Up` |

O `web` demora porque o entrypoint aplica **todas** as migrations antes de
servir. O `proxy` só sobe depois que ele responde — é o que evita a janela de
502 que existiria sem a sonda de saúde.

```powershell
docker compose --env-file .env -f docker/compose.yml logs web | Select-String "migrat|iniciando"
```

Você deve ver `aplicando migrations (prisma migrate deploy)` e, depois,
`iniciando servidor Next`.

### O serviço `seed` não aparece — está certo

Ele fica sob um *profile* e só roda quando chamado. Sem isso, a carga inicial
rodaria a cada `up` e a cada reboot do servidor.

---

## Parte 3 — Semear (a carga inicial do cutover)

Cria o setor **Gestão da Qualidade** e o **primeiro RGQ**. Roda uma vez, e sai.

```powershell
docker compose --env-file .env -f docker/compose.yml --profile seed run --rm seed
```

### O que você deve ver

```
[seed] RNC_SEQ_INICIAL validado: 1
[seed] RAC_SEQ_INICIAL validado: 1
[seed] setores base garantidos: Gestão da Qualidade
[seed] RGQ admin garantido: "admin" (papel RGQ, precisa trocar a senha no 1º acesso).
```

As duas primeiras linhas são a validação dos sequenciais: um erro de digitação
neles **aborta aqui**, antes de existir qualquer documento — e não na hora de
abrir a primeira RNC.

> **Só um setor é criado, de propósito.** Setor não é excluído neste sistema, é
> inativado — um "Administrativo" semeado por conveniência ficaria para sempre
> no banco de produção. Os setores reais entram pela tela, no passo 6.

---

## Parte 4 — Verificar que a base está zerada

Antes do primeiro login. Se houver documento aqui, alguém homologou na base de
produção e a numeração real já nasceu suja.

```powershell
docker compose --env-file .env -f docker/compose.yml exec db psql -U rnc -d rnc -c "SELECT (SELECT count(*) FROM \"Rnc\") AS rnc, (SELECT count(*) FROM \"Rac\") AS rac, (SELECT count(*) FROM \"Usuario\") AS usuarios, (SELECT count(*) FROM \"Setor\") AS setores;"
```

Esperado: `rnc = 0`, `rac = 0`, `usuarios = 1`, `setores = 1`.

Se `rnc` ou `rac` for maior que zero, **pare**. Ou você está apontando para a
base errada, ou homologou aqui. Homologação tem stack própria
(`docker/compose.homolog.yml`) exatamente para isso — ver
`docs/roteiro-homologacao.md`.

---

## Parte 5 — Primeiro login

1. De **outra máquina** da rede (não do servidor — é o teste que importa), abra
   `http://<ip-do-servidor>:8091`
2. Entre com `admin` e a `SEED_ADMIN_SENHA_TEMPORARIA`
3. O sistema **força** a troca de senha. Escolha a definitiva e guarde-a bem
4. Confirme que a lista de RNC abre vazia e que o menu de administração aparece

### Se a tela não abrir

| Sintoma | Causa provável |
|---|---|
| Abre no servidor, não abre nas estações | Perfil de rede `Public` ou regra de firewall faltando (passo 0.4) |
| Não abre em lugar nenhum, `proxy` reiniciando | Porta 8091 ocupada ou reservada (passo 0.3) |
| Página em branco / 502 | O `web` ainda não terminou as migrations. `docker compose ... logs web` |
| Login "aceita" e volta para a tela de login | `SESSION_COOKIE_SECURE=true` sem HTTPS — o navegador descarta o cookie em silêncio. Volte para `false` e recrie o `web` |
| 404 de corpo vazio em tudo, inclusive `/login` | `Caddyfile` com bloco de host nomeado. O correto é o curinga `:80` |

---

## Parte 6 — Cadastrar a estrutura real (o RGQ faz)

Nesta ordem — usuário precisa de setor para existir.

### 6.1 Setores

Menu **Setores** → **Novo setor**, um por um.

- [ ] Todos os setores que vão emitir ou tratar não conformidade
- [ ] Nome como a empresa o chama (aparece no FOR 004 impresso)

> Setor cadastrado errado se **renomeia**; setor a mais se **inativa**. Nenhum
> dos dois se apaga — o histórico dos documentos depende deles.

### 6.2 Usuários

Menu **Usuários** → **Novo usuário**. Para cada pessoa:

| Campo | Como preencher |
|---|---|
| Usuário (login) | Padrão único e curto (ex.: primeira letra + sobrenome) |
| Nome | Nome completo — é o que sai no carimbo de assinatura |
| Setor | O setor real |
| Perfil | **Comum** para a maioria · **Líder de setor** para quem precisa ver o setor inteiro · **RGQ** só para a Gestão da Qualidade |
| Senha temporária | Gerada pelo sistema, mostrada **uma vez só** — anote e entregue |

- [ ] Cada pessoa recebeu a senha temporária dela
- [ ] Todo mundo sabe que a primeira entrada exige trocar a senha

### 6.3 Crie o segundo RGQ (recomendado)

Leva dois minutos e **elimina o único ponto de falha da administração**. Com um
RGQ só, perder essa senha trava tudo: não há recuperação por e-mail, e quem
reseta senha dos outros é o RGQ.

- [ ] Segundo RGQ criado (pode ser conta de reserva, com a senha em envelope)

---

## Parte 7 — Depois de um reboot do Windows

O Docker Desktop precisa **iniciar com o Windows** para o sistema voltar sozinho.
Confira em Settings → General → *Start Docker Desktop when you sign in*.

> Atenção: em muitas instalações isso só vale quando **alguém faz logon**. Num
> servidor que reinicia sozinho de madrugada e fica na tela de bloqueio, os
> contêineres podem não subir. Se for o caso, configure logon automático ou
> deixe registrado que, após reboot, alguém precisa entrar no servidor.

Checklist pós-reboot:

```powershell
docker compose --env-file .env -f docker/compose.yml ps
```

- [ ] Os quatro serviços de pé, `db` e `web` como `healthy`
- [ ] O site abre de uma estação
- [ ] A pasta de backup recebeu o dump do dia (ou receberá, pelo catch-up)

Os serviços têm `restart: unless-stopped`: voltam sozinhos, **desde que** o
Docker suba.

---

## Parte 8 — Rollback

**A janela de rollback fecha no primeiro documento real.**

### Antes do primeiro RNC/RAC real

```powershell
docker compose --env-file .env -f docker/compose.yml down -v
```

Apaga tudo, inclusive o banco. Corrija o que precisa, e recomece da Parte 2.

### Depois do primeiro documento real

**Nunca use `down -v`.** RNC e RAC não são excluídos (§9) e a `LogAuditoria` é
append-only — apagar o volume destrói registro assinado, e não há desfazer.

Para parar sem perder nada:

```powershell
docker compose --env-file .env -f docker/compose.yml down     # sem o -v
```

Para voltar a uma versão anterior da aplicação: `git checkout` do commit
anterior e `up -d --build`. O banco fica onde está. **Migration não volta
atrás** — se a versão anterior não conhece uma coluna nova, restaure um dump
(ver `docs/operacao-backup.md`).

---

## Parte 9 — "Perdi a senha do admin"

O cenário do RGQ único (D2). O sistema **não tem** recuperação por e-mail, e
bloqueia inativar ou rebaixar o último RGQ ativo justamente para nunca ficar sem
nenhum. Existem duas saídas.

### Caminho A — criar um segundo RGQ pelo seed (recomendado)

Não envolve SQL nenhum e usa só o que já existe. O seed é idempotente e **nunca
reseta a senha de quem já existe** — então ele não conserta o `admin`, mas cria
um RGQ novo, que conserta.

```powershell
docker compose --env-file .env -f docker/compose.yml --profile seed run --rm `
  -e SEED_ADMIN_USERNAME=rgq-reserva `
  -e SEED_ADMIN_SENHA_TEMPORARIA=<SENHA-GERADA-AGORA> `
  seed
```

> Gere a senha na hora, não copie a do exemplo (PowerShell):
> `-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 16 | % {[char]$_})`

Depois:

1. Entre como `rgq-reserva` e troque a senha (o sistema exige)
2. Menu **Usuários** → `admin` → **Resetar senha**
3. O sistema mostra a nova senha temporária **uma vez só** — anote
4. Entre como `admin`, troque a senha, e **inative** o `rgq-reserva` se ele não
   for ficar (inativar, nunca apagar)

### Caminho B — gravar o hash direto no banco (último recurso)

Só se o caminho A falhar. Duas etapas: gerar um hash **Argon2id** (o mesmo
algoritmo do login) e gravá-lo.

```powershell
# 1) Gerar o hash — roda na imagem do seeder, que tem a biblioteca
docker compose --env-file .env -f docker/compose.yml --profile seed run --rm `
  --entrypoint node seed `
  -e "require('@node-rs/argon2').hash('<SENHA-GERADA-AGORA>').then(h => console.log(h))"

# 2) Gravar (troque <HASH> pela saída acima, entre aspas simples)
docker compose --env-file .env -f docker/compose.yml exec db psql -U rnc -d rnc `
  -c "UPDATE \"Usuario\" SET \"senhaHash\" = '<HASH>', \"precisaTrocarSenha\" = true, ativo = true WHERE username = 'admin';"
```

Esperado: `UPDATE 1`. Entre com a senha escolhida; o sistema força a troca.

> `precisaTrocarSenha = true` **não é enfeite**: a senha passou por uma linha de
> comando e por este documento. Ela é temporária por construção.
>
> Esta é a **única** escrita manual prevista no banco de produção. Não existe
> equivalente para RNC, RAC ou `LogAuditoria` — a tabela de log tem gatilhos que
> recusam `UPDATE` e `DELETE`, e isso é requisito de escopo, não configuração.

---

## Parte 10 — Checklist de encerramento do go-live

- [ ] Os quatro serviços de pé, `db` e `web` como `healthy`
- [ ] O sistema abre de pelo menos duas estações diferentes
- [ ] `admin` com senha definitiva trocada
- [ ] Segundo RGQ criado
- [ ] Setores reais cadastrados
- [ ] Usuários reais cadastrados, cada um com a senha temporária entregue
- [ ] `SELECT count(*)` de RNC e RAC ainda em zero (a homologação foi na stack isolada)
- [ ] Primeiro backup gerado na pasta (`docs/operacao-backup.md`)
- [ ] Tarefa Agendada do vigia criada
- [ ] Ensaio de restauração feito **pelo menos uma vez**
- [ ] Guias de treinamento impressos e entregues (`docs/treinamento/`)
- [ ] O `.env` guardado em local seguro, **fora** deste servidor

Só depois disso o papel para de circular.
