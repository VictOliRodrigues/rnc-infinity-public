#!/bin/sh
# Um dump do banco do Sistema de RNC — T10.1 (escopo §8 e §9).
#
# UMA EXECUÇÃO = UM DUMP. Quem decide QUANDO rodar é o `agendador.sh`; este
# script só sabe fazer um backup e dizer se deu certo. A separação existe para
# que o operador consiga rodar um backup sob demanda sem mexer no agendamento:
#
#   docker compose -f docker/compose.yml exec backup sh /backup/backup.sh
#
# (`sh <caminho>` e não o caminho direto: a pasta entra por bind mount
# somente-leitura e o bit de execução pode não sobreviver a um clone no Windows.)
#
# O dump cobre o banco INTEIRO — RNC e RAC juntos, mais a LogAuditoria e os
# cadastros. Não há backup parcial: §9 exige o registro completo.
#
# ─────────────────────────────────────────────────────────────────────────────
# POR QUE TANTA CONFERÊNCIA DEPOIS DE `pg_dump`
# ─────────────────────────────────────────────────────────────────────────────
# Um backup que falha em silêncio é pior que backup nenhum: dá a sensação de
# proteção e só se descobre no dia da restauração, que é o pior dia possível
# para descobrir. As falhas reais que este script pega:
#
#   • destino não gravável (pasta do Windows renomeada, disco cheio, permissão
#     perdida num update) — o `pg_dump` escreveria em lugar nenhum;
#   • conexão que cai no meio — sobra um arquivo truncado com cara de dump bom;
#   • dump que "funcionou" mas saiu vazio (banco errado, schema errado);
#   • índice ilegível — o arquivo existe, tem tamanho, e o `pg_restore` não o lê.
#
# `set -eu`: qualquer comando com erro aborta (nada de continuar sobre um passo
# que falhou) e variável não definida é erro, não string vazia.
set -eu

# ── Parâmetros (todos vêm do compose, que os lê do .env) ─────────────────────
DESTINO="${BACKUP_DIR:-/backups}"
BANCO="${POSTGRES_DB:-rnc}"
RETENCAO_DIAS="${BACKUP_RETENCAO_DIAS:-30}"
TAMANHO_MINIMO="${BACKUP_TAMANHO_MINIMO_BYTES:-20480}"

# Host, porta, usuário e senha NÃO aparecem aqui: chegam como PGHOST/PGPORT/
# PGUSER/PGPASSWORD, que a libpq lê sozinha. É o que mantém a senha fora da
# linha de comando (onde um `ps` a mostraria) e fora deste arquivo versionado.

# As 6 tabelas do modelo (§7 do RNC + §10 do RAC). Se o dump não trouxer todas,
# ele não serve — e é assim que se pega um dump feito contra o banco errado ou
# contra um schema que perdeu uma migration.
TABELAS_ESPERADAS="Setor Usuario Rnc LogAuditoria Rac RacAcao"

registrar() {
	echo "[backup $(date '+%Y-%m-%d %H:%M:%S')] $*"
}

falhar() {
	registrar "ERRO: $*"
	exit 1
}

CARIMBO="$(date '+%Y%m%d-%H%M%S')"
ARQUIVO="${DESTINO}/rnc-${CARIMBO}.dump"
# Escreve em `.parcial` e só renomeia no fim, depois de TODAS as conferências.
# Um arquivo com a extensão final é, por contrato, um dump conferido — a
# retenção e o vigia contam com isso. Sem esta etapa, um dump interrompido pelo
# desligamento do servidor ficaria na pasta parecendo o backup do dia.
PARCIAL="${ARQUIVO}.parcial"

# Se qualquer passo abaixo abortar, o parcial não fica para trás.
limpar_parcial() {
	[ -f "$PARCIAL" ] && rm -f "$PARCIAL"
	return 0
}
trap limpar_parcial EXIT

registrar "iniciando — banco '${BANCO}' em '${PGHOST:-?}', destino '${DESTINO}'"

# ── 1. O destino existe e aceita escrita ─────────────────────────────────────
[ -d "$DESTINO" ] || falhar "a pasta de destino '${DESTINO}' não existe (confira BACKUP_DIR_HOST no .env e se a pasta foi criada no servidor)."

TESTE_ESCRITA="${DESTINO}/.escrita-$$"
if ! : > "$TESTE_ESCRITA" 2>/dev/null; then
	falhar "a pasta '${DESTINO}' não aceita escrita. Em bind mount do Windows, isso costuma ser compartilhamento de disco não liberado no Docker Desktop."
fi
rm -f "$TESTE_ESCRITA"

# ── 2. O banco está vivo ─────────────────────────────────────────────────────
# Antes do dump, e não durante: `pg_isready` falha em 1 segundo com mensagem
# clara, enquanto um `pg_dump` sem servidor demora e erra de forma mais opaca.
pg_isready --dbname="$BANCO" --quiet || falhar "o banco '${BANCO}' não respondeu ao pg_isready. O serviço 'db' está de pé?"

# ── 3. O dump ────────────────────────────────────────────────────────────────
# `--format=custom` (e não SQL puro): é comprimido, permite restauração seletiva
# e — o que importa aqui — carrega um ÍNDICE que o `pg_restore --list` lê, o que
# torna o passo 5 possível. Um `.sql` só se valida lendo o arquivo inteiro.
registrar "gerando o dump..."
pg_dump --format=custom --no-owner --no-privileges --dbname="$BANCO" --file="$PARCIAL" \
	|| falhar "pg_dump falhou. Nenhum arquivo foi publicado no destino."

# ── 4. Piso de tamanho ───────────────────────────────────────────────────────
# Um dump de banco recém-criado já passa de alguns kB (schema, enums, índices,
# triggers de append-only). Abaixo do piso, o arquivo é lixo — banco errado,
# schema vazio ou escrita interrompida.
TAMANHO="$(wc -c < "$PARCIAL" | tr -d ' ')"
if [ "$TAMANHO" -lt "$TAMANHO_MINIMO" ]; then
	falhar "o dump saiu com ${TAMANHO} bytes, abaixo do mínimo de ${TAMANHO_MINIMO}. Suspeite de banco vazio ou de conexão interrompida."
fi
registrar "dump gerado: ${TAMANHO} bytes"

# ── 5. O índice é legível ────────────────────────────────────────────────────
# É a prova barata de que o arquivo não está truncado: o índice do formato
# custom fica NO FIM do arquivo, então um dump cortado no meio falha aqui.
INDICE="$(mktemp)"
pg_restore --list "$PARCIAL" > "$INDICE" 2>/dev/null \
	|| falhar "o pg_restore não conseguiu ler o índice do dump — arquivo truncado ou corrompido."

# ── 6. As 6 tabelas estão lá ─────────────────────────────────────────────────
# O espaço no fim do padrão é obrigatório: sem ele, "Rac" casaria com a linha de
# "RacAcao" e uma ausência de verdade passaria despercebida.
for tabela in $TABELAS_ESPERADAS; do
	grep -q "TABLE DATA public ${tabela} " "$INDICE" \
		|| falhar "a tabela '${tabela}' não está no dump. O dump foi feito contra o banco certo?"
done
rm -f "$INDICE"
registrar "índice conferido: as 6 tabelas do modelo estão no dump"

# ── 7. Publicação ────────────────────────────────────────────────────────────
# `mv` dentro do mesmo sistema de arquivos é a operação mais próxima de atômica
# que existe aqui: o vigia e a retenção nunca enxergam um arquivo pela metade.
mv "$PARCIAL" "$ARQUIVO"
trap - EXIT
registrar "backup publicado: ${ARQUIVO}"

# ── 8. O que tem dentro (para o log) ─────────────────────────────────────────
# Não valida nada — informa. É o número que o operador confere quando desconfia
# de que "o backup está rodando mas o sistema está vazio", e é a linha que dá
# sentido ao histórico do `docker compose logs backup`.
contar() {
	psql --dbname="$BANCO" --tuples-only --no-align --command="SELECT count(*) FROM \"$1\";" 2>/dev/null || echo "?"
}
registrar "conteúdo do banco — RNC: $(contar Rnc) · RAC: $(contar Rac) · LogAuditoria: $(contar LogAuditoria)"

# ── 9. Retenção local ────────────────────────────────────────────────────────
# Apaga só o que casa com o padrão dos dumps publicados. `.parcial` fica de fora
# do padrão de propósito: se um sobreviveu a um kill -9, o operador o vê.
if [ "$RETENCAO_DIAS" -gt 0 ]; then
	REMOVIDOS=0
	# `-mtime +N` = modificado há mais de N dias completos.
	for antigo in $(find "$DESTINO" -maxdepth 1 -type f -name 'rnc-*.dump' -mtime "+${RETENCAO_DIAS}" 2>/dev/null); do
		rm -f "$antigo" && REMOVIDOS=$((REMOVIDOS + 1))
	done
	registrar "retenção de ${RETENCAO_DIAS} dias aplicada — ${REMOVIDOS} arquivo(s) antigo(s) removido(s)"
fi

TOTAL="$(find "$DESTINO" -maxdepth 1 -type f -name 'rnc-*.dump' 2>/dev/null | wc -l | tr -d ' ')"
registrar "concluído — ${TOTAL} dump(s) na pasta"
