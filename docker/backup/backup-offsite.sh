#!/bin/sh
# Backup OFFSITE do Sistema de RNC — perfil VPS/Linux (T10.5 · Fase F-2).
#
# UMA EXECUÇÃO = UM BACKUP CIFRADO ENVIADO PARA FORA DA VPS. É o par Linux do
# `backup.sh` (perfil LAN Windows), com duas garantias a mais que §9 exige quando
# o servidor está exposto à internet:
#
#   1. **Cifra ANTES de sair da máquina.** O dump é criptografado com `age` usando
#      uma chave PÚBLICA (`AGE_RECIPIENT`). A chave PRIVADA fica FORA da VPS (cofre
#      de senhas / HSM). Se a VPS for invadida, o atacante não decifra os backups;
#      se o objeto no S3 vazar, idem. Restaurar exige a privada, que o servidor
#      nunca vê.
#   2. **Envia para armazenamento de objeto** (S3/compatível), que sobrevive à
#      perda do disco E do servidor — a pasta local só protege contra perder o
#      volume, não o host.
#
# O dump cobre o banco INTEIRO (RNC + RAC + LogAuditoria + cadastros). Não há
# backup parcial (§8/§9).
#
# ─────────────────────────────────────────────────────────────────────────────
# PRÉ-REQUISITOS (instalados na imagem/host que roda este script)
# ─────────────────────────────────────────────────────────────────────────────
#   • pg_dump / pg_restore / pg_isready — MESMA major do servidor (Postgres 16).
#   • age               — cifra (https://github.com/FiloSottile/age).
#   • rclone (preferido) OU aws (CLI da AWS) — envio para o objeto.
#
# ─────────────────────────────────────────────────────────────────────────────
# VARIÁVEIS
# ─────────────────────────────────────────────────────────────────────────────
# Conexão (a libpq lê sozinha — a senha NÃO passa pela linha de comando):
#   PGHOST · PGPORT · PGUSER · PGPASSWORD          (como no serviço `backup`)
#   POSTGRES_DB      nome do banco (passado explicitamente; NUNCA PGDATABASE, para
#                    um pg_restore manual sem -d não ter para onde escrever por engano)
# Cifra:
#   AGE_RECIPIENT    OBRIGATÓRIA. Chave PÚBLICA age (`age1...`) ou `ssh-ed25519 ...`.
# Destino do objeto (defina UM):
#   OFFSITE_RCLONE_REMOTE   ex.: `s3:rnc-backups/prod`  (usa rclone)
#   OFFSITE_S3_URI          ex.: `s3://rnc-backups/prod` (usa a AWS CLI)
# Ajustes:
#   BACKUP_DIR                    pasta de staging local (default /backups)
#   BACKUP_TAMANHO_MINIMO_BYTES   piso do dump (default 20480)
#   BACKUP_OFFSITE_RETENCAO_DIAS  retenção no objeto via rclone (default 30; 0 desliga)
#
# `set -eu`: erro em qualquer passo aborta; variável indefinida é erro, não vazio.
set -eu

BANCO="${POSTGRES_DB:-rnc}"
STAGING="${BACKUP_DIR:-/backups}"
TAMANHO_MINIMO="${BACKUP_TAMANHO_MINIMO_BYTES:-20480}"
RETENCAO_DIAS="${BACKUP_OFFSITE_RETENCAO_DIAS:-30}"

# As 6 tabelas do modelo (§7 do RNC + §10 do RAC). Dump sem todas não serve.
TABELAS_ESPERADAS="Setor Usuario Rnc LogAuditoria Rac RacAcao"

registrar() { echo "[backup-offsite $(date '+%Y-%m-%d %H:%M:%S')] $*"; }
falhar() { registrar "ERRO: $*"; exit 1; }
tem() { command -v "$1" >/dev/null 2>&1; }

CARIMBO="$(date '+%Y%m%d-%H%M%S')"
BASE="rnc-${CARIMBO}.dump"
PARCIAL="${STAGING}/${BASE}.parcial"
CIFRADO="${STAGING}/${BASE}.age"

# Staging sempre limpo, mesmo em falha: o texto CLARO do dump não pode ficar para
# trás na VPS (o cru é justamente o que a cifra existe para não deixar exposto).
limpar() {
	[ -f "$PARCIAL" ] && rm -f "$PARCIAL"
	[ -f "$CIFRADO" ] && rm -f "$CIFRADO"
	return 0
}
trap limpar EXIT

# ── 0. Pré-condições ─────────────────────────────────────────────────────────
[ -n "${AGE_RECIPIENT:-}" ] || falhar "AGE_RECIPIENT (chave PÚBLICA age) não definida — sem ela o backup sairia em claro, e este script recusa fazer isso."
tem age || falhar "o binário 'age' não está no PATH — a cifra é obrigatória no perfil offsite."
[ -d "$STAGING" ] || falhar "a pasta de staging '${STAGING}' não existe."

# Escolhe o transporte pelo que estiver configurado (rclone tem prioridade).
MODO_ENVIO=""
if [ -n "${OFFSITE_RCLONE_REMOTE:-}" ]; then
	tem rclone || falhar "OFFSITE_RCLONE_REMOTE definido, mas 'rclone' não está no PATH."
	MODO_ENVIO="rclone"
elif [ -n "${OFFSITE_S3_URI:-}" ]; then
	tem aws || falhar "OFFSITE_S3_URI definido, mas a AWS CLI ('aws') não está no PATH."
	MODO_ENVIO="aws"
else
	falhar "defina OFFSITE_RCLONE_REMOTE (rclone) ou OFFSITE_S3_URI (aws) — sem destino, o backup não sai da VPS."
fi

registrar "iniciando — banco '${BANCO}' em '${PGHOST:-?}', envio via ${MODO_ENVIO}"

# ── 1. Banco vivo ────────────────────────────────────────────────────────────
pg_isready --dbname="$BANCO" --quiet || falhar "o banco '${BANCO}' não respondeu ao pg_isready."

# ── 2. Dump (formato custom: comprimido + índice legível pelo pg_restore) ─────
registrar "gerando o dump..."
pg_dump --format=custom --no-owner --no-privileges --dbname="$BANCO" --file="$PARCIAL" \
	|| falhar "pg_dump falhou. Nada foi cifrado nem enviado."

# ── 3. Piso de tamanho ───────────────────────────────────────────────────────
TAMANHO="$(wc -c < "$PARCIAL" | tr -d ' ')"
[ "$TAMANHO" -ge "$TAMANHO_MINIMO" ] \
	|| falhar "o dump saiu com ${TAMANHO} bytes, abaixo do mínimo de ${TAMANHO_MINIMO} — suspeite de banco vazio ou conexão interrompida."
registrar "dump gerado: ${TAMANHO} bytes"

# ── 4. Índice legível (prova de que não está truncado) ───────────────────────
INDICE="$(mktemp)"
pg_restore --list "$PARCIAL" > "$INDICE" 2>/dev/null \
	|| falhar "o pg_restore não leu o índice do dump — arquivo truncado ou corrompido."

# ── 5. As 6 tabelas estão lá (o espaço no fim do padrão evita 'Rac' casar 'RacAcao') ─
for tabela in $TABELAS_ESPERADAS; do
	grep -q "TABLE DATA public ${tabela} " "$INDICE" \
		|| falhar "a tabela '${tabela}' não está no dump. O dump foi feito contra o banco certo?"
done
rm -f "$INDICE"
registrar "índice conferido: as 6 tabelas do modelo estão no dump"

# ── 6. Cifra (chave PÚBLICA; a privada fica FORA da VPS) ──────────────────────
# `-r` = recipient (chave pública). Só quem tem a PRIVADA (no cofre, nunca aqui)
# decifra. É o que torna seguro deixar o objeto num bucket e perder o disco.
registrar "cifrando com age..."
age -r "$AGE_RECIPIENT" -o "$CIFRADO" "$PARCIAL" \
	|| falhar "a cifra com age falhou. Nada foi enviado."
# O texto claro já cumpriu seu papel — remova-o antes do envio (defesa em profundidade).
rm -f "$PARCIAL"

TAMANHO_CIFRADO="$(wc -c < "$CIFRADO" | tr -d ' ')"
[ "$TAMANHO_CIFRADO" -gt 0 ] || falhar "o arquivo cifrado saiu vazio."

# ── 7. Envio para o objeto ───────────────────────────────────────────────────
registrar "enviando ${BASE}.age (${TAMANHO_CIFRADO} bytes)..."
if [ "$MODO_ENVIO" = "rclone" ]; then
	rclone copyto "$CIFRADO" "${OFFSITE_RCLONE_REMOTE}/${BASE}.age" \
		|| falhar "rclone falhou ao enviar para '${OFFSITE_RCLONE_REMOTE}'."
else
	aws s3 cp "$CIFRADO" "${OFFSITE_S3_URI%/}/${BASE}.age" \
		|| falhar "aws s3 cp falhou ao enviar para '${OFFSITE_S3_URI}'."
fi
registrar "enviado: ${BASE}.age"

# ── 8. Retenção no objeto ────────────────────────────────────────────────────
# rclone: apaga objetos mais velhos que N dias. AWS: o certo é uma LIFECYCLE POLICY
# no bucket (mais barata e sem risco de o script apagar demais) — não fazemos
# delete client-side aqui de propósito.
if [ "$RETENCAO_DIAS" -gt 0 ]; then
	if [ "$MODO_ENVIO" = "rclone" ]; then
		rclone delete --min-age "${RETENCAO_DIAS}d" "$OFFSITE_RCLONE_REMOTE" 2>/dev/null \
			&& registrar "retenção de ${RETENCAO_DIAS}d aplicada no remote" \
			|| registrar "aviso: a retenção via rclone não pôde ser aplicada (backup já foi enviado)."
	else
		registrar "retenção no S3: configure uma LIFECYCLE POLICY de ${RETENCAO_DIAS} dias no bucket (não é feita por este script)."
	fi
fi

# O trap de limpeza remove o cifrado do staging — o que importa já está no objeto.
registrar "concluído — backup offsite cifrado publicado."
