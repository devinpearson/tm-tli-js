# Server deployment

TLI runs on the Hetzner server as the compose stack in [compose.yml](compose.yml), in
`~/stacks/tli`: the app (container `tli`, a standalone Next.js server on `127.0.0.1:8095`,
read-only filesystem except the uploads volume `tli_uploads`) and its own PostgreSQL 16
(`tli-db-1`, reachable only inside the stack, volume `tli_pgdata`). nginx on the host serves https://tli.devinpearson.me and proxies to the app.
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
  - `EMAIL_SERVER`, `EMAIL_FROM`: SMTP for all email (sign-in links, completion certificates,
    reminders). Without them every email, sign-in links included, only goes to the container log.
  - `CRON_SECRET`: `openssl rand -hex 32`. The bearer secret for scheduled jobs (below); while it
    is unset `/api/cron/*` answers `503` and no reminders are sent.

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

## Emails and the reminder cron

The app sends three kinds of email, all through [../src/lib/email.ts](../src/lib/email.ts) with the
shared layout in [../src/lib/email-templates.ts](../src/lib/email-templates.ts): sign-in and
registration links, a certificate email when a learner completes a course, and reminders about
unfinished courses ([../src/lib/reminders.ts](../src/lib/reminders.ts)). Links in them use
`AUTH_URL`, so it must be the public URL.

Reminders go to learners who have reminders on (profile, or the unsubscribe link in each
reminder), for courses that are in progress on a published course with no activity for 7 days,
at most once every 14 days per course. Each run sends one email per learner, to at most 200
learners; `more: true` in the answer means the rest are picked up by the next run. The host calls
it once a day; Ansible should install this cron entry for the deploy user (crontab or
`/etc/cron.d/tli-reminders`), reading the secret from `secrets.env` (written unquoted, `CRON_SECRET=…`) and the port from
the stack's `.env`:

```cron
0 8 * * * cd ~/stacks/tli && . ./.env && CRON_SECRET=$(grep '^CRON_SECRET=' secrets.env | cut -d= -f2-) && curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" "http://127.0.0.1:${APP_PORT:-8095}/api/cron/reminders" >> ~/stacks/tli/reminders.log 2>&1
```

The answer is JSON counts, e.g. `{"learners":12,"sent":12,"failed":0,"skipped":0,"more":false}`;
`401` means the secret doesn't match, `503` that `CRON_SECRET` isn't set in the container. The
counts are also in `docker compose logs app`. A reminder whose sending fails is retried on the
next run.

Unsubscribing: each reminder links to `/unsubscribe?token=…` (an HMAC of the user id under a key
derived from `AUTH_SECRET`; rotating `AUTH_SECRET` breaks the links in emails already sent).
Opening it only shows a confirmation button; the button, and mail clients' own unsubscribe
buttons (`List-Unsubscribe` with `List-Unsubscribe-Post`, RFC 8058), POST to the same URL. Gmail
and Yahoo only show their button for mail that passes DKIM, so sign mail from `EMAIL_FROM`'s
domain.

## Uploads

Admins upload lesson videos and downloads from the course editor (Upload buttons beside the video
and file URL fields); `/admin/uploads` lists them with where they're used, and deletes unused ones.
The rules are in [../src/lib/uploads.ts](../src/lib/uploads.ts):

- **Types**, decided from the file's first bytes (never the name or the browser's Content-Type):
  MP4 video (an `ftyp` box with an MP4 brand; QuickTime `.mov` is refused) up to 500 MB; PDF,
  Word, PowerPoint and Excel (`.docx`/`.pptx`/`.xlsx`: a ZIP plus the extension) up to 25 MB; PNG
  and JPEG up to 10 MB.
- **Storage:** `UPLOADS_DIR` (`/app/uploads` in the image), the named volume `tli_uploads` in
  [compose.yml](compose.yml). Files get random names (`<32 hex>.<ext>`); the `Upload` table keeps
  the original name, type, size and uploader. Uploads and deletions are in the audit log.
- **Serving:** `/uploads/<name>`, to signed-in users only, with `Range` support (video seeking),
  ETag/Last-Modified and `Cache-Control: private`. Documents download; videos and images open
  inline.
- **nginx** must let the bodies through. In the TLI site (Ansible), for the upload endpoint at
  least:

  ```nginx
  location = /api/admin/uploads/file.upload {
      client_max_body_size 510m;      # nginx's default is 1m
      proxy_request_buffering off;    # stream to the app instead of spooling to nginx's disk
      proxy_read_timeout 600s;
      proxy_send_timeout 600s;
      proxy_pass http://127.0.0.1:8095;
      # plus the same proxy_set_header lines as the main location
  }
  ```

  Without it nginx answers `413 Request Entity Too Large` for anything over 1 MB.
- **Disk:** check free space on the server before a season of video uploads
  (`docker system df -v | grep tli_uploads`).

## Backups

Back up **both** volumes: the database and the uploads. A database restore without the uploads
leaves lessons pointing at missing files (learners get 404s), and the reverse leaves files that
nothing lists. Take them together:

```bash
cd ~/stacks/tli
docker compose exec -T db pg_dump -U tli -Fc tli > "tli-$(date +%F).dump"
docker run --rm -v tli_uploads:/uploads:ro -v "$PWD":/backup alpine \
  tar czf "/backup/tli-uploads-$(date +%F).tgz" -C /uploads .
```

Restore the uploads into the volume with the app stopped:

```bash
docker compose stop app
docker run --rm -v tli_uploads:/uploads -v "$PWD":/backup alpine \
  sh -c 'tar xzf /backup/tli-uploads-YYYY-MM-DD.tgz -C /uploads && chown -R 1000:1000 /uploads'
docker compose start app
```

Partial uploads are written as hidden `.*.part` files and removed when an upload fails; any left
by a crash can be deleted (`docker compose exec app sh -c 'rm -f /app/uploads/.*.part'`).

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
docker compose exec db pg_dump -U tli -Fc tli > tli.dump   # database only: see Backups
```

## History

- **November 2026:** moved from SQLite (`prisma/dev.db`, better-sqlite3) to PostgreSQL before
  launch. The SQLite migrations were replaced by one PostgreSQL `init` migration; no data was
  carried over.
