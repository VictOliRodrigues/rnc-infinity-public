# Operação do backup — Sistema de RNC + RAC

**Referência:** Escopo v1.0 §8 e §9 — *"backup diário automático, com pelo menos uma cópia fora do host do Docker"*
**Épica:** E10 — Operação e implantação (T10.1)
**Horário:** 01:00 · **Retenção local:** 30 dias · **Destino:** pasta do servidor (`BACKUP_DIR_HOST`)

> **O backup que nunca foi restaurado não existe.** A Parte 4 deste documento —
> o ensaio de restauração — é a única parte que **prova** que o resto funciona.
> Faça-a no go-live e repita a cada seis meses.

> **Perfil LAN.** Este documento é o backup do perfil **rede local**: `pg_dump`
> diário para a pasta do servidor (`BACKUP_DIR_HOST`), com a cópia offsite via SMB
> (entregue e desligada, decisão D1). No perfil **VPS pública** o backup é o
> [`docker/backup/backup-offsite.sh`](../docker/backup/backup-offsite.sh): mesmo
> `pg_dump` validado, mas **cifrado com `age`** (chave privada FORA da VPS) e enviado
> para **S3/objeto** — ver [`deploy-coolify.md`](deploy-coolify.md), passo 15. O
> **ensaio de restauração** (Parte 4) vale para os dois: sempre em banco descartável,
> nunca por cima de produção.

---

## Parte 1 — Como funciona

Três peças, duas dentro do Docker e uma fora.

| Peça | Onde | O que faz |
|---|---|---|
| `docker/backup/agendador.sh` | contêiner `backup` | Acorda de minuto em minuto; quando passa da hora do dia e o dia ainda não foi feito, dispara o dump |
| `docker/backup/backup.sh` | contêiner `backup` | Uma execução = um dump, com todas as conferências |
| `docker/backup/vigia-backup.ps1` | Tarefa Agendada do Windows | Alarme de rotina parada + cópia para a rede (desligada) |

### O que o dump contém

O banco **inteiro**: RNC, RAC, plano de ação, usuários, setores e a
`LogAuditoria`. Não existe backup parcial — §9 exige o registro completo, e a
trilha de auditoria vale tanto quanto os documentos.

### O que o `backup.sh` confere antes de publicar o arquivo

Um backup que falha em silêncio é pior que backup nenhum: dá sensação de
proteção e só se descobre no dia da restauração. Por isso, a cada execução:

1. A pasta de destino existe e **aceita escrita**
2. O banco responde (`pg_isready`)
3. O dump é gravado como **`.parcial`** e só é renomeado no fim
4. O arquivo passa do **tamanho mínimo** (`BACKUP_TAMANHO_MINIMO_BYTES`)
5. O **índice é legível** (`pg_restore --list`) — no formato *custom* o índice
   fica no fim do arquivo, então um dump truncado falha exatamente aqui
6. As **6 tabelas** do modelo estão dentro (`Setor`, `Usuario`, `Rnc`,
   `LogAuditoria`, `Rac`, `RacAcao`)

Só então o arquivo vira `rnc-AAAAMMDD-HHMMSS.dump`. **Um arquivo com essa
extensão é, por contrato, um dump conferido.** Qualquer falha aborta a execução,
o parcial é removido e nada é publicado.

### Catch-up

Servidor desligado à 01:00 e religado às 08:30 faz o backup do dia **às 08:30**,
em vez de pular o dia. É a diferença entre ter e não ter o backup de ontem num
servidor que é reiniciado à noite.

### Ver a rotina trabalhando

```powershell
docker compose --env-file .env -f docker/compose.yml logs --tail 50 backup
```

```
[agendador ...] de pé — dump diário às 01:00, destino '/backups'
[backup ...] dump gerado: 143210 bytes
[backup ...] índice conferido: as 6 tabelas do modelo estão no dump
[backup ...] backup publicado: /backups/rnc-20260724-010003.dump
[backup ...] conteúdo do banco — RNC: 12 · RAC: 3 · LogAuditoria: 187
[backup ...] retenção de 30 dias aplicada — 0 arquivo(s) antigo(s) removido(s)
```

A linha do conteúdo não valida nada — **informa**. É o número que responde
"o backup está rodando, mas está salvando alguma coisa?".

---

## Parte 2 — O vigia (Tarefa Agendada do Windows)

O contêiner não tem como avisar ninguém: não manda e-mail e não toca alarme. Num
servidor sem monitoramento, o **código de saída de uma Tarefa Agendada** é o
único sinal visível de que a rotina parou.

### Criar a tarefa

Rode o PowerShell **como administrador**, ajustando o caminho do repositório:

```powershell
schtasks /Create `
  /TN "Sistema RNC - Vigia de backup" `
  /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\rnc\rnc-infinity\docker\backup\vigia-backup.ps1 -Pasta C:\rnc\backups" `
  /SC DAILY /ST 01:30 `
  /RU "$env:USERDOMAIN\$env:USERNAME" /RP `
  /RL LIMITED
```

`01:30` — trinta minutos depois do dump, com folga para bancos grandes.
O `/RP` pede a senha da conta; sem ela a tarefa não roda com o usuário logado
fora.

### Conferir

```powershell
schtasks /Query /TN "Sistema RNC - Vigia de backup" /V /FO LIST
schtasks /Run   /TN "Sistema RNC - Vigia de backup"
```

No Agendador de Tarefas, a coluna **"Resultado da última execução"** é o alarme:

| Resultado | Significado | O que fazer |
|---|---|---|
| `0x0` | Tudo certo | Nada |
| `0x2` | A pasta local não existe | Confira `BACKUP_DIR_HOST` e se a pasta foi renomeada |
| `0x3` | Não há dump nenhum | A rotina nunca rodou, ou grava em outro lugar |
| `0x4` | **O dump mais novo passou de 36h — A ROTINA PAROU** | Parte 5 |
| `0x5` | A cópia para a rede falhou | Parte 6 |

> **Por que 36h e não 24h.** Por causa do catch-up: um servidor que ficou
> desligado à 01:00 gera o dump mais tarde no mesmo dia, e um limite de 24h
> daria alarme falso — alarme falso recorrente é alarme que ninguém olha mais.

---

## Parte 3 — Rodar um backup sob demanda

Antes de uma atualização, antes de mexer em dado, ou quando a chefia pede.

```powershell
docker compose --env-file .env -f docker/compose.yml exec backup sh /backup/backup.sh
```

Não interfere no agendamento: o dump do dia sai do mesmo jeito.

```powershell
Get-ChildItem C:\rnc\backups\rnc-*.dump | Sort-Object LastWriteTime -Descending | Select-Object -First 5 Name, Length, LastWriteTime
```

---

## Parte 4 — Ensaio de restauração

**A parte que prova o resto.** Restaure num banco **descartável**, dentro do
mesmo contêiner do Postgres — **nunca** por cima do banco de produção.

> ⚠️ **Nunca** rode `pg_restore` com `--clean`, `--create` ou apontando para
> `rnc`. Restaurar por cima da produção apaga documentos assinados e a
> `LogAuditoria` — e não há desfazer. O serviço `backup` deliberadamente **não**
> define `PGDATABASE` justamente para que um comando digitado sem `-d` não tenha
> para onde escrever por engano.

### 4.1 Escolha o dump

```powershell
Get-ChildItem C:\rnc\backups\rnc-*.dump | Sort-Object LastWriteTime -Descending | Select-Object -First 1
```

### 4.2 Crie o banco descartável

```powershell
docker compose --env-file .env -f docker/compose.yml exec db psql -U rnc -d postgres -c "CREATE DATABASE rnc_ensaio;"
```

### 4.3 Restaure nele

Troque o nome do arquivo pelo escolhido:

```powershell
docker compose --env-file .env -f docker/compose.yml exec backup `
  pg_restore --dbname=rnc_ensaio --no-owner --no-privileges /backups/rnc-20260724-010003.dump
```

Avisos sobre *owner* e *privileges* são normais. Erro de tabela ausente **não é**.

### 4.4 Confira o conteúdo

```powershell
docker compose --env-file .env -f docker/compose.yml exec db psql -U rnc -d rnc_ensaio -c "SELECT (SELECT count(*) FROM \"Rnc\") AS rnc, (SELECT count(*) FROM \"Rac\") AS rac, (SELECT count(*) FROM \"Usuario\") AS usuarios, (SELECT count(*) FROM \"LogAuditoria\") AS auditoria;"
```

- [ ] Os números batem com os do log do dia do dump
- [ ] Um RNC assinado que você conhece está lá, com o carimbo:

```powershell
docker compose --env-file .env -f docker/compose.yml exec db psql -U rnc -d rnc_ensaio -c "SELECT numero, status, \"assinadoEmitenteEm\" FROM \"Rnc\" ORDER BY \"criadoEm\" DESC LIMIT 5;"
```

### 4.5 Apague o banco de ensaio

```powershell
docker compose --env-file .env -f docker/compose.yml exec db psql -U rnc -d postgres -c "DROP DATABASE rnc_ensaio;"
```

- [ ] **Ensaio feito.** Anote a data — é o que o auditor externo pergunta.

### E se a restauração for de verdade?

Mesma sequência, mas com o sistema **parado** e num banco novo, promovido depois:

1. `docker compose ... stop web` — ninguém escrevendo
2. Restaure num banco novo (`rnc_restaurado`), conferindo como acima
3. Renomeie: `ALTER DATABASE rnc RENAME TO rnc_avariado;` e
   `ALTER DATABASE rnc_restaurado RENAME TO rnc;`
4. `docker compose ... start web`
5. **Guarde `rnc_avariado`** até ter certeza. Ele é a única cópia do que havia
   entre o último dump e o incidente

---

## Parte 5 — O alarme de idade disparou

Resultado `0x4`: o dump mais novo passou de 36h.

```powershell
# 1) O agendador está de pé?
docker compose --env-file .env -f docker/compose.yml ps backup

# 2) O que ele disse?
docker compose --env-file .env -f docker/compose.yml logs --tail 100 backup

# 3) Force um backup e leia a mensagem de erro
docker compose --env-file .env -f docker/compose.yml exec backup sh /backup/backup.sh
```

| Mensagem | Causa | Correção |
|---|---|---|
| `a pasta de destino ... não existe` | Pasta renomeada/apagada, ou compartilhamento de disco desligado no Docker Desktop | Recrie a pasta; libere o disco em Settings → Resources → File sharing |
| `não aceita escrita` | Permissão perdida (comum depois de update do Windows) | Ajuste a permissão da pasta |
| `não respondeu ao pg_isready` | O serviço `db` caiu | `docker compose ... ps` e suba o `db` |
| `abaixo do mínimo de N bytes` | Banco errado ou conexão interrompida | Confira `POSTGRES_DB`; rode de novo |
| `a tabela 'X' não está no dump` | Dump contra o banco errado, ou migration faltando | Confira `PGHOST`/`POSTGRES_DB`; veja o log do `web` |
| Contêiner `backup` ausente | Subiu sem ele | `docker compose ... up -d backup` |

Disco cheio também produz falha — confira o espaço livre em `C:`. Trinta dumps
de 30 dias ocupam pouco, mas o disco é compartilhado com o volume do banco.

---

## Parte 6 — O que guardar junto do dump

**Um dump sozinho não devolve o sistema.** Guarde, no mesmo lugar seguro e
**fora deste servidor**:

| Item | Sem ele... |
|---|---|
| **O arquivo `.env`** | Sem `POSTGRES_PASSWORD` o banco restaurado não aceita conexão; sem `SESSION_SECRET` ninguém abre sessão. São os dois segredos que **não existem em lugar nenhum além dele** |
| O repositório (ou o commit exato) | O dump é do schema daquela versão; restaurar num código mais antigo é migration que não volta |
| Este documento e o runbook | O procedimento tem de estar legível quando o servidor não estiver |

> O `.env` **não** é versionado, de propósito — segredo não entra em repositório.
> A consequência é que perdê-lo é perder o acesso ao próprio backup. Guarde-o
> uma vez, e de novo a cada troca de segredo.

---

## Parte 7 — Ligar a cópia para a rede

**Hoje está desligada** (decisão D1). O backup existe apenas neste servidor: isso
protege contra perder o **volume do Docker** (recriação de contêiner, `down -v`
acidental, corrupção), mas **não** contra perder o servidor — disco morto,
ransomware ou formatação levam banco e backup juntos. O escopo §9 pede a cópia
fora do host, e ela fica pendente por decisão consciente.

O código já está pronto no `vigia-backup.ps1`. **Ligar é preencher um parâmetro.**

### O passo

Defina a pasta de rede, dê permissão de escrita à conta que vai rodar a tarefa,
e recrie a tarefa com `-Destino`:

```powershell
schtasks /Delete /TN "Sistema RNC - Vigia de backup" /F

schtasks /Create `
  /TN "Sistema RNC - Vigia de backup" `
  /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\rnc\rnc-infinity\docker\backup\vigia-backup.ps1 -Pasta C:\rnc\backups -Destino \\servidor-arquivos\backups\rnc" `
  /SC DAILY /ST 01:30 `
  /RU "DOMINIO\conta-de-servico" /RP `
  /RL LIMITED
```

### ⚠️ A armadilha: não crie a tarefa como `SYSTEM`

`/RU SYSTEM` parece a escolha natural para uma tarefa de servidor — e é a
errada aqui. A conta `SYSTEM` acessa a rede com a **identidade da máquina**
(`DOMINIO\SERVIDOR$`), que normalmente **não tem permissão** no
compartilhamento. O resultado é o pior possível: a tarefa **"tem sucesso"** e
não copia nada. O alarme de idade continua verde, porque o dump local existe.

Use uma conta de domínio com permissão de escrita na pasta de rede.

### Confira que copiou de verdade

```powershell
schtasks /Run /TN "Sistema RNC - Vigia de backup"
Get-ChildItem \\servidor-arquivos\backups\rnc\rnc-*.dump | Sort-Object LastWriteTime -Descending | Select-Object -First 3
```

- [ ] O dump mais novo do servidor **está** na rede

### Por que o vigia faz isso, e não o contêiner

- O contêiner **nunca vê a credencial** do compartilhamento: quem autentica é a
  conta da Tarefa Agendada, então não há usuário nem senha de rede escritos em
  arquivo nenhum.
- Um volume CIFS montado pelo Compose faria a **queda do share impedir o
  contêiner de subir**. Do jeito atual, se a rede cair, o dump local sai igual e
  só a cópia falha.

### Por que sem `/MIR`

O `robocopy /MIR` espelha: apagaria no destino exatamente os dumps que a
retenção local já removeu do servidor — matando a razão de existir da cópia
remota, que é **guardar mais**. A retenção do destino é própria
(`-RetencaoDias`).

---

## Resumo operacional

| Quando | O quê |
|---|---|
| Diário, 01:00 | Dump automático (nada a fazer) |
| Diário, 01:30 | Vigia confere a idade e sinaliza |
| Semanal | Olhar o "Resultado da última execução" no Agendador |
| Mensal | Conferir o espaço livre em disco |
| Semestral | **Ensaio de restauração** (Parte 4) |
| A cada troca de segredo | Guardar o `.env` novo junto do backup |
