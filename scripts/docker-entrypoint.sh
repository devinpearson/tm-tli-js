#!/bin/sh
# Container start-up: work out DATABASE_URL, apply pending Prisma migrations, then serve.
# Fails fast (and the container exits) when the database is missing or a migration fails.
set -eu

if [ -z "${DATABASE_URL:-}" ]; then
  : "${POSTGRES_HOST:?DATABASE_URL or POSTGRES_HOST must be set}"
  : "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD must be set}"
  # The password must be URL-safe (Ansible generates an alphanumeric one).
  DATABASE_URL="postgresql://${POSTGRES_USER:-tli}:${POSTGRES_PASSWORD}@${POSTGRES_HOST}:${POSTGRES_PORT:-5432}/${POSTGRES_DB:-tli}"
  export DATABASE_URL
fi

: "${AUTH_SECRET:?AUTH_SECRET must be set}"

(cd /app/migrate && node node_modules/prisma/build/index.js migrate deploy)

exec "$@"
