#!/bin/sh
# Entrypoint do contêiner web.
#
# 1) Aplica as migrations pendentes no boot (escopo §8: "migrations rodam no
#    start do container web"). `migrate deploy` só APLICA migrations já
#    versionadas — nunca gera nem edita, então é seguro em produção.
# 2) Sobe o servidor standalone do Next (apps/web/server.js).
#
# A carga inicial (seed: primeiro RGQ + setores) NÃO roda aqui — é idempotente
# e executada separadamente (`pnpm db:seed` / `db:reset`), para não acoplar o
# start do servidor à criação de credencial de admin.
set -e

SCHEMA="/app/packages/db/prisma/schema.prisma"

echo "[entrypoint] aplicando migrations (prisma migrate deploy)..."
prisma migrate deploy --schema "$SCHEMA"

echo "[entrypoint] iniciando servidor Next (standalone) em ${HOSTNAME}:${PORT}..."
exec node apps/web/server.js
