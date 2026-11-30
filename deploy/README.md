# Server deployment

TLI runs on the Hetzner server as the compose stack in [compose.yml](compose.yml), in
`~/stacks/tli`: the app (container `tli`, a standalone Next.js server on `127.0.0.1:8095`,
read-only filesystem except the uploads volume `tli_uploads`) and its own PostgreSQL 16
(`tli-db-1`, reachable only inside the stack, volume `tli_pgdata`). nginx on the host serves https://tli.devinpearson.me and proxies to the app.
The image is `ghcr.io/devinpearson/tm-tli-js` (the workflow names it after the repository).
The DNS record is an A record to the server, **DNS only** in Cloudflare. Proxied, Cloudflare
refuses request bodies over 100 MB, which cuts off video uploads. nginx trusts `CF-Connecting-IP`
only from Cloudflare's addresses, so the rate limits still see real clients if it's ever proxied.
The server's monitoring should require both containers and probe `/api/health`, which also checks
the database.

## Who sets up what

- **Ansible** (`~/projects/ansible/hetzner`, `playbooks/configure-tli.yml`): the stack folder,
  `secrets.env` and `app.env`, nginx with TLS (including large upload bodies), the daily
  reminder timer (`tli-reminders.timer`), the hourly scheduled-publishing timer
  (`tli-publish.timer`), and, with `vault_github_token`, the stack itself.
  `secrets.env` (mode 600, never leaves the server) holds:
  - `POSTGRES_PASSWORD`: URL-safe (hex); the app builds `DATABASE_URL` from it.
  - `AUTH_SECRET`: generated once and kept.
  - `ADMIN_EMAILS`: comma-separated emails that become admins when they register or sign in.
  - `EMAIL_SERVER`, `EMAIL_FROM`: SMTP for all email (sign-in links, completion certificates,
    reminders). Without them no email is delivered and the log only says so (subject, no address
    or link). To sign the first admin in before SMTP exists, set `EMAIL_LOG_BODIES=true` in
    `app.env`, restart, take the link from `docker logs tli`, then remove it and restart again.
  - `CRON_SECRET`: the bearer secret for scheduled jobs (below); while it is unset
    `/api/cron/*` answers `503` and no reminders are sent.

  `app.env` holds plain settings (optional; the app has defaults). Values set in compose's
  `environment:` would override it, so these stay out of compose:
  - `TLI_TIME_ZONE` (default `UTC`): the IANA time zone that decides which training round a
    completion falls in and the date on its certificate. Set it to the district's, for example
    `Africa/Johannesburg`.
  - `TLI_DISTRICTS` (optional, for example `74`): the district or districts TLI serves, whose
    clubs club search lists first. Without it, the districts admins have given leader access in.
  - `TM_API_URL` (default `https://tm-api.devinpearson.me`): the Toastmasters reports API used to
    look clubs up. The app needs outbound HTTPS to it; when it can't be reached, club search falls
    back to typing the club number, saved without a name, division or area.
  - `LEGAL_CONTACT_EMAIL`: the contact shown on the Terms of Use and Privacy pages.
- **Every push to `main`** ([../.github/workflows/deploy.yml](../.github/workflows/deploy.yml)):
  `bun run ci` (type-check, Biome, unit tests), build the image, run
  [../scripts/docker-smoke-test.sh](../scripts/docker-smoke-test.sh) against a throwaway
  PostgreSQL, push `sha-<commit>` and `latest` to GHCR, copy `compose.yml` to the server, write
  `IMAGE_TAG` and `APP_PORT` to `.env` beside it, then `docker compose up --wait`. The container
  applies pending Prisma migrations (`prisma/migrations`) as it starts
  ([../scripts/docker-entrypoint.sh](../scripts/docker-entrypoint.sh)). If the release doesn't
  become healthy, the previous `IMAGE_TAG` is started again and the run fails. The deploy stops
  early if `secrets.env` is missing.

Repository secrets: `SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY` (the same deploy user and key as the other stacks). Repository variable `APP_PORT`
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
it once a day: Ansible installs `tli-reminders.timer` (08:00 in `TLI_TIME_ZONE`, log in
`/var/log/tli-reminders.log`), which runs `/usr/local/bin/tli-cron reminders`. Without Ansible, the
equivalent cron entry for the deploy user reads the secret from `secrets.env` (written unquoted,
`CRON_SECRET=…`) and the port from the stack's `.env`:

```cron
0 8 * * * cd ~/stacks/tli && . ./.env && CRON_SECRET=$(grep '^CRON_SECRET=' secrets.env | cut -d= -f2-) && curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" "http://127.0.0.1:${APP_PORT:-8095}/api/cron/reminders" >> ~/stacks/tli/reminders.log 2>&1
```

The answer is JSON counts, e.g. `{"learners":12,"sent":12,"failed":0,"skipped":0,"more":false}`;
`401` means the secret doesn't match, `503` that `CRON_SECRET` isn't set in the container. The
counts are also in `docker compose logs app`. A reminder whose sending fails is retried on the
next run.

### Scheduled publishing

Courses can be given a "Publish on" and an "Unpublish on" time in the course editor (entered in
`TLI_TIME_ZONE`). They are applied by `POST /api/cron/publish`, with the same secret, which must
be called **every hour** (a course is published or unpublished within the hour after its time).
Each run publishes or unpublishes what is due, clears the dates it applied and records each change
in the audit log ("TLI (scheduled job)"); a course without lessons isn't published and is tried
again on the next run. Ansible installs `tli-publish.timer` for this (five past every hour, log in
`/var/log/tli-publish.log`). Without Ansible, the equivalent cron entry for the deploy user is:

```cron
5 * * * * cd ~/stacks/tli && . ./.env && CRON_SECRET=$(grep '^CRON_SECRET=' secrets.env | cut -d= -f2-) && curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" "http://127.0.0.1:${APP_PORT:-8095}/api/cron/publish" >> ~/stacks/tli/publish.log 2>&1
```

The answer is JSON, e.g. `{"published":1,"unpublished":0,"cleared":0,"blocked":[]}` (`blocked`
lists the ids of courses due to publish that have no lessons); `401` and `503` mean the same as
for reminders.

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
- **Backups:** the server's nightly `db-backup` dumps `tli-db-1` and archives the volume as
  `files-tli_uploads.tar.gz` (Ansible `configure-db-backups.yml`); see Backups for doing it by hand.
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

## Logs

The app writes one JSON object per line to the container's stdout (debug, info) and stderr
(warn, error), through [../src/lib/logger.ts](../src/lib/logger.ts). Docker keeps them and the
server's promtail ships them to Loki with the other containers' logs:

```json
{"time":"2026-11-26T08:00:01.412Z","level":"info","msg":"Reminder run finished","route":"/api/cron/reminders","method":"POST","learners":12,"sent":12,"failed":0,"skipped":0,"more":false,"durationMs":412}
{"time":"2026-11-26T08:03:12.020Z","level":"error","msg":"Unhandled server error","route":"/courses/[slug]","routeType":"render","method":"GET","path":"/courses/club-officer-training","digest":"2817364521","error":{"name":"Error","message":"…","stack":"…"}}
```

Always `time`, `level` and `msg`; then context such as `route`, `method`, `userId`,
`courseId`, `durationMs`, `digest` and `error` (`name`, `message`, `stack`). Ids only: values
under keys such as `password`, `token`, `secret`, `authorization`, `cookie` and `email` are
`[redacted]`, and so are email addresses, bearer tokens, `user:pass@` in URLs and query values
like `token=` and `email=` in any text, so sign-in links never appear in these lines.

- `LOG_LEVEL` (`debug`, `info`, `warn`, `error`; default `info` in production) goes in `app.env`.
  `LOG_FORMAT=pretty` gives the readable development lines instead of JSON.
- Info events: completions recorded, quiz attempts, reminder runs (counts), uploads stored,
  refused and deleted, accounts created and deleted, data exports, sign-in emails sent. Route
  failures are logged at error with the route and the error.
- **Finding a digest:** the error pages show "Reference for support: 2817364521". Every
  unhandled server error is logged by `onRequestError` ([../src/instrumentation.ts](../src/instrumentation.ts))
  with that digest. In Grafana: `{container="tli"} |= "2817364521"` (or
  `{container="tli"} | json | level="error"` for all errors; use the label your promtail config
  gives the container). On the server: `docker logs tli 2>&1 | grep 2817364521`.
- Without `EMAIL_SERVER`, [../src/lib/email.ts](../src/lib/email.ts) logs `Email not sent:
  EMAIL_SERVER is not set` with the subject only. Whole emails (address and working sign-in link,
  as plain text) are printed only in development, or in production with `EMAIL_LOG_BODIES=true`,
  which is for getting the first admin in and should not be left on.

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
