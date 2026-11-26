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

  `compose.yml` also sets `TM_API_URL`, the Toastmasters reports API that registration and the
  profile use to look clubs up (default `https://tm-api.devinpearson.me`; override it in the
  stack's `.env`). The app needs outbound HTTPS to it. When it can't be reached, club search
  falls back to typing the club number, which is saved as typed without a name, division or area.
  It also sets `TLI_TIME_ZONE` (default `UTC`): the IANA time zone that decides which training
  round a completion falls in. Set it to the district's, for example `Africa/Johannesburg`.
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

## Rate limits and security headers

- **Rate limits** ([../src/lib/rate-limit.ts](../src/lib/rate-limit.ts)): registration is limited
  to 40 attempts an hour per client IP; magic-link requests to 5 per 15 minutes per email address
  and 20 per 15 minutes per client IP. Over the limit the app answers `429` with `Retry-After`.
  The counters are **in memory**, which is right for the single `tli` container: they reset on
  every deploy or restart, and they would need a shared store (PostgreSQL or Redis) before the app
  is ever run as more than one instance. Everyone on one venue network shares an IP, so raise
  `RATE_LIMITS` before an in-person session where a room registers at once.
- **Client IP** ([../src/lib/client-ip.ts](../src/lib/client-ip.ts)): the right-most
  `X-Forwarded-For` entry, falling back to `X-Real-IP`. The nginx site must therefore set
  `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` and
  `proxy_set_header X-Real-IP $remote_addr;` (as `configure-tm-contest.yml` does). Without them
  a client could choose its own rate-limit key. If a CDN or a second proxy is ever added in front
  of nginx, `getClientIp` has to skip one more entry from the right.
- **Security headers** ([../next.config.ts](../next.config.ts)): Content-Security-Policy,
  `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy` and,
  in production, `Strict-Transport-Security`. The app sends them itself, so don't add the same
  headers in nginx (duplicates of CSP are combined and can only tighten it, which breaks the
  video players). A new video or file host needs adding to the CSP there.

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
