#!/bin/sh
# Agendador do backup diário — entrypoint do serviço `backup` (T10.1).
#
# ─────────────────────────────────────────────────────────────────────────────
# POR QUE UM LAÇO COM `sleep` E NÃO `cron`
# ─────────────────────────────────────────────────────────────────────────────
# Parece a escolha errada até se olhar o que as alternativas custam aqui:
#
#   • `crond` do BusyBox — passa ao job um AMBIENTE MÍNIMO. As variáveis que o
#     Compose injeta (PGHOST, PGUSER, PGPASSWORD, POSTGRES_DB, BACKUP_*) NÃO
#     chegariam ao `backup.sh`, e o erro apareceria à 01:00, sem ninguém
#     olhando, num servidor sem monitoramento. Contornar isso exige exportar o
#     ambiente para um arquivo e recarregá-lo no job — mais peça para quebrar
#     do que este laço inteiro.
#   • `supercronic` — resolveria, mas exige baixar um binário externo para
#     dentro de um servidor de rede interna. Dependência nova para agendar uma
#     tarefa por dia.
#
# E o laço dá de brinde o CATCH-UP: servidor desligado à 01:00 e religado às
# 08:30 faz o backup do dia às 08:30, em vez de pular o dia inteiro. `cron` não
# faz isso — e num servidor de empresa que é desligado ou reiniciado à noite,
# essa é a diferença entre ter e não ter o backup de ontem.
#
# O custo é um processo dormindo e acordando de minuto em minuto. Em CPU, nada.
set -eu

DESTINO="${BACKUP_DIR:-/backups}"
# Hora do disparo, em HH:MM de 24h, no fuso do contêiner (TZ do compose).
HORA_ALVO="${BACKUP_HORA:-01:00}"

registrar() {
	echo "[agendador $(date '+%Y-%m-%d %H:%M:%S')] $*"
}

# ── Encerramento limpo ───────────────────────────────────────────────────────
# Um shell como PID 1 IGNORA SIGTERM por padrão. Sem este trap, todo
# `docker compose down` ou `restart` esperaria a carência inteira e mataria o
# contêiner com SIGKILL — inclusive no meio de um `pg_dump`, deixando um
# `.parcial` para trás.
ESPERA=""
encerrar() {
	registrar "SIGTERM recebido — encerrando."
	# Derruba o `sleep` em segundo plano junto; sem isto ele viraria órfão.
	[ -n "$ESPERA" ] && kill "$ESPERA" 2>/dev/null
	exit 0
}
trap encerrar TERM INT

# ── Marcador de "já rodou hoje" ──────────────────────────────────────────────
# Fica no bind mount (a pasta do Windows), e NÃO dentro do contêiner, de
# propósito: um `docker compose up -d --build` recria o contêiner e apagaria um
# marcador interno, fazendo o backup rodar de novo no mesmo dia. No bind mount
# ele sobrevive a recriação, a atualização de imagem e a reboot.
MARCADOR="${DESTINO}/.ultimo-backup"

ultimo_dia() {
	if [ -f "$MARCADOR" ]; then
		cat "$MARCADOR" 2>/dev/null || echo ""
	else
		echo ""
	fi
}

# "01:00" → 100 · "08:30" → 830. Comparar minutos do dia como inteiro evita
# comparação de strings com `<`/`>`, que não é POSIX em `test` e se comporta
# diferente entre shells. `-ge` lê os dois em base 10, então o zero à esquerda
# de "0830" não vira octal.
ALVO_HHMM="$(echo "$HORA_ALVO" | tr -d ':')"

registrar "de pé — dump diário às ${HORA_ALVO}, destino '${DESTINO}'"
registrar "retenção local: ${BACKUP_RETENCAO_DIAS:-30} dias"

while true; do
	HOJE="$(date '+%Y-%m-%d')"
	AGORA_HHMM="$(date '+%H%M')"

	# Dispara quando a hora do dia JÁ PASSOU do alvo e o dia ainda não foi
	# marcado. `-ge` (e não `=`) é o catch-up: às 08:30 de um dia cujo backup da
	# 01:00 se perdeu com o servidor desligado, a condição continua verdadeira.
	if [ "$(ultimo_dia)" != "$HOJE" ] && [ "$AGORA_HHMM" -ge "$ALVO_HHMM" ]; then
		registrar "disparando o backup de ${HOJE} (alvo ${HORA_ALVO})"

		# `if` em vez de deixar o `set -e` abortar: uma falha de hoje NÃO pode
		# derrubar o agendador — daqui a um minuto ele tem de tentar de novo.
		# Quem grita sobre a falha é o vigia do Windows, pela idade do dump mais
		# novo (o contêiner não tem como mandar e-mail nem tocar alarme).
		# Invocado por `sh <caminho>`, e não como executável: a pasta entra por
		# bind mount somente-leitura, e um repositório clonado no Windows nem
		# sempre traz o bit de execução. Depender dele daria "permission denied"
		# à 01:00, no servidor, e em lugar nenhum antes disso.
		if sh /backup/backup.sh; then
			echo "$HOJE" > "$MARCADOR"
			registrar "backup de ${HOJE} concluído."
		else
			registrar "AVISO: o backup de ${HOJE} FALHOU. O dia não foi marcado; haverá nova tentativa no próximo minuto."
		fi
	fi

	# 60s de resolução basta para uma tarefa diária. O `sleep` vai para segundo
	# plano e o `wait` fica na frente porque um `trap` só é atendido ENTRE
	# comandos: com `sleep 60` em primeiro plano, um `down` esperaria até um
	# minuto. Com `wait`, o sinal interrompe na hora.
	sleep 60 &
	ESPERA=$!
	wait "$ESPERA" || true
	ESPERA=""
done
