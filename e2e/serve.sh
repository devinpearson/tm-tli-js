#!/usr/bin/env bash
# The app as the Playwright tests see it (playwright.config.ts starts this as its webServer):
# a production build (`next build` into .next-e2e, so it never touches the dev server's .next)
# served by `next start` on localhost:${E2E_PORT:-3100}, against a fresh copy of the e2e
# database. Emails are written to EMAIL_OUTBOX_DIR (src/lib/email.ts) for the tests to read.
#
#   E2E_SKIP_BUILD=1   reuse the last .next-e2e build (only after a full run; sources unchanged)
#
# The environment (database URL, outbox, ports, ADMIN_EMAILS, ...) comes from playwright.config.ts.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

: "${DATABASE_URL:?set by playwright.config.ts}"
: "${E2E_PORT:?set by playwright.config.ts}"
export NEXT_DIST_DIR=.next-e2e
export NEXT_TELEMETRY_DISABLED=1

# Reset between runs: an empty outbox, and drop and recreate the database, then apply the migrations.
rm -rf "${EMAIL_OUTBOX_DIR:?set by playwright.config.ts}"
mkdir -p "$EMAIL_OUTBOX_DIR"
bun e2e/reset-db.ts
bunx prisma migrate deploy

if [[ "${E2E_SKIP_BUILD:-}" != "1" || ! -f .next-e2e/BUILD_ID ]]; then
  # `next build` adds .next-e2e/types to tsconfig.json's include list and points next-env.d.ts at
  # .next-e2e: both are put back afterwards so the e2e build leaves no changes behind.
  BACKUP="$(mktemp -d)"
  cp tsconfig.json "$BACKUP/tsconfig.json"
  if [[ -f next-env.d.ts ]]; then cp next-env.d.ts "$BACKUP/next-env.d.ts"; fi
  restore() {
    cp "$BACKUP/tsconfig.json" tsconfig.json
    if [[ -f "$BACKUP/next-env.d.ts" ]]; then cp "$BACKUP/next-env.d.ts" next-env.d.ts; fi
    rm -rf "$BACKUP"
  }
  trap restore EXIT
  bunx next build
  restore
  trap - EXIT
fi

exec bunx next start --hostname localhost --port "$E2E_PORT"
