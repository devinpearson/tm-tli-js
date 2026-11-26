# Server deployment

TLI runs on the Hetzner server as the compose stack in [compose.yml](compose.yml), in
`~/stacks/tli`: the app (container `tli`, a standalone Next.js server on `127.0.0.1:8095`,
read-only filesystem) and its own PostgreSQL 16 (`tli-db-1`, reachable only inside the stack,
volume `tli_pgdata`). nginx on the host serves https://tli.devinpearson.me and proxies to the app.
The server's monitoring should require both containers and probe `/api/health`, which also checks
the database.

## Who sets up what

- **Ansible** (`~/projects/ansible/hetzner`, `playbooks/configure-tli.yml`, to be written from
  `configure-tm-contest.yml`): the stack folder, `secrets.env` (mode 600, never leaves the
  server), nginx and the TLS certificate, and `tli_upstream_port: 8095`.
  `secrets.env` holds:
  - `POSTGRES_PASSWORD`: URL-safe (alphanumeric); the app builds `DATABASE_URL` from it.
  - `AUTH_SECRET`: `openssl rand -base64 32`.
  - `ADMIN_EMAILS`: comma-separated emails that become admins when they register or sign in.
  - `EMAIL_SERVER`, `EMAIL_FROM`: SMTP for magic links. Without them sign-in links only go to
    the container log.
- **Every push to `main`** ([../.github/workflows/deploy.yml](../.github/workflows/deploy.yml)):
  `bun run ci` (type-check, Biome, unit tests), build the image, run
  [../scripts/docker-smoke-test.sh](../scripts/docker-smoke-test.sh) against a throwaway
  PostgreSQL, push `sha-<commit>` and `latest` to GHCR, copy `compose.yml` to the server, write
  `IMAGE_TAG` and `APP_PORT` to `.env` beside it, then `docker compose up --wait`. The container
  applies pending Prisma migrations (`prisma/migrations`) as it starts
  ([../scripts/docker-entrypoint.sh](../scripts/docker-entrypoint.sh)). If the release doesn't
  become healthy, the previous `IMAGE_TAG` is started again and the run fails. The deploy stops
  early if `secrets.env` is missing.

Secrets: `SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY`. Repository variable `APP_PORT`
(default 8095).

## Locally

```bash
docker build -t tli:local .
bash scripts/docker-smoke-test.sh tli:local
```

## On the server

```bash
cd ~/stacks/tli
docker compose ps
docker compose logs -f app
docker compose exec db psql -U tli -d tli -c '\dt'
docker compose exec db pg_dump -U tli -Fc tli > tli.dump   # backup
```

## History

- **November 2026:** moved from SQLite (`prisma/dev.db`, better-sqlite3) to PostgreSQL before
  launch. The SQLite migrations were replaced by one PostgreSQL `init` migration; no data was
  carried over.
