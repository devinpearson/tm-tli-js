# Toastmasters Leadership Institute LMS

Mobile-first learning platform for Toastmasters club officers and district leaders. Learners register with their member details, watch Vimeo-based training, resume where they left off, and complete courses with configurable watch requirements plus attestation. Admins manage courses and export progress reports.

## Stack

- Next.js 16 App Router (TypeScript), standalone output in Docker
- Tailwind CSS + shadcn/ui
- Prisma 7 + PostgreSQL (`@prisma/adapter-pg`)
- Auth.js magic-link email authentication
- Vimeo Player SDK + video.js for local files
- Bun (package manager, scripts, `bun test`) and Biome (lint + format)

## Getting started

Needs Bun 1.3.5+ and Docker (for the local PostgreSQL).

```bash
bun install
cp .env.example .env        # then set AUTH_SECRET (openssl rand -base64 32) and ADMIN_EMAILS
bun run db:up               # PostgreSQL 16 on 127.0.0.1:5434 (compose.dev.yml)
bun run db:migrate          # apply prisma/migrations
bun run db:seed             # sample course
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Registration and sign-in

Registering saves the details as a pending registration and emails a link. The account is only
created when that link is used, so nobody can register an address they don't control or claim a
member number by typing it in. Pending registrations expire after 24 hours.

The pages never reveal whether an email or member number is already registered: registration and
"send magic link" always give the same answer. What differs is the email:

- an existing account gets a sign-in link;
- a new registration gets a confirmation link;
- a registration whose member number belongs to another account is told to contact the district;
- an address with no account is told how to register.

When `EMAIL_SERVER` is not configured, these emails (with their links) are printed to the terminal
running `bun run dev`.

## Lesson video sources

Admins can configure each lesson as one of:

- `Vimeo`: the numeric Vimeo video ID (the video must allow embedding)
- `YouTube`: a YouTube link (watch, youtu.be, Shorts, embed or live) or the 11-character
  video ID; links are reduced to the ID when saved. The video must be public or unlisted, with
  embedding allowed
- `Video file (MP4)`: a direct path like `/videos/officer-training.mp4`

For local files, place videos under `public/videos/` so they are served by Next.js and play through `video.js`.

Every lesson also needs its duration in seconds: watch progress is measured against it and isn't
read from the video. All three players track time actually played and stop learners skipping
ahead of what they've watched.

With **Enforce lesson sequence** on, each lesson unlocks only once every required lesson before
it meets the watch requirement (optional lessons never block). Locked lessons show a lock in the
outline, and the progress API refuses to record them.

## Module text and downloads

Each module can include:

- Optional introductory text shown above its lessons
- An optional downloadable file (PDF or other) via a public URL like `/files/checklist.pdf`

Place downloadable files under `public/files/`.

The sample seed uses local test videos and includes a module download at `/files/officer-checklist.txt`.

## Mobile testing notes

- Layout is designed for 375px first, then enhanced at `md` breakpoints.
- Form inputs use 16px text on mobile to prevent iOS Safari auto-zoom.
- Test login, registration, course watch/resume, and attestation on a phone.

## Admin features

- `/admin/courses` — create courses, modules, and lessons
- `/admin/users` — promote learners to admin
- `/admin/reports` — filter progress and export CSV

Admins can still use the learner dashboard to complete their own training.

## Scripts

- `bun run dev` — development server
- `bun run build` — production build
- `bun run ci` — type-check, Biome check and unit tests (no database needed)
- `bun run check:fix` — apply Biome lint fixes and formatting
- `bun test` — unit tests (`src/**/*.test.ts`)
- `bun run test:db` — route tests against PostgreSQL (`tests/db/*.dbtest.ts`); see below
- `bun run test:e2e` — Playwright end-to-end tests in Chromium (`e2e/`); see below
- `bun run db:up` / `db:down` — start or stop the local PostgreSQL
- `bun run db:migrate` — create/apply migrations in development (`prisma migrate dev`)
- `bun run db:seed` — seed the sample course
- `bun run db:studio` — inspect the database

## Database tests

`tests/db/*.dbtest.ts` call the route handlers (`POST(request, { params })`) against a real
PostgreSQL: registration, progress and watch credit, attestation, completions, retakes,
certificate PDFs, unsubscribe and the admin users and reports APIs. They need a separate database
whose name contains `test`, because every table is emptied before each test; anything else is
refused.

```bash
bun run db:up
docker exec tli-dev-db-1 createdb -U tli tli_test   # once
TEST_DATABASE_URL=postgresql://tli:tli@127.0.0.1:5434/tli_test bun run test:db
```

`test:db` ([scripts/test-db.ts](scripts/test-db.ts)) applies the migrations to that database, then
runs `bun test` with [tests/db/setup.ts](tests/db/setup.ts) preloaded. The preload points
`DATABASE_URL` at it and replaces what leaves the process: `auth()` (tests pick the session with
`signIn(user)`), the clubs lookup, email sending and Next.js request-only APIs. Extra arguments go
to `bun test`, e.g. `bun run test:db -t "sequence"` or `bun run test:db ./tests/db/admin.dbtest.ts`.

The `.dbtest.ts` suffix keeps them out of plain `bun test`. Pull requests run both in
`.github/workflows/quality.yml`; pushes to `main` run them in `deploy.yml` before building.

## End-to-end tests

`e2e/*.e2e.ts` drive the app in Chromium with Playwright ([playwright.config.ts](playwright.config.ts)):

- **learner** (desktop and phone size): register with club search and consent, confirm with the
  emailed link, watch a 10-second MP4 lesson to completion, mark a reading read, fail and then
  pass a quiz, attest, open the certificate and check it signed out at `/verify/<code>`;
- **admin**: sign in as an `ADMIN_EMAILS` address, build a course in the editor (module, MP4
  lesson by URL, reading, quiz question), publish it and find a learner's completion in Reports;
- **access**: the landing page and the sign-in redirect for visitors, `/admin` closed to learners,
  drafts not found;
- **accessibility**: axe-core (WCAG 2.1 A/AA) on the public, learner and admin pages. Issues that
  were already there are listed in `KNOWN_VIOLATIONS` in `e2e/accessibility.e2e.ts`; remove them as they're fixed.

```bash
bun run db:up
bunx playwright install chromium      # once, and after upgrading @playwright/test
bun run test:e2e                      # 1-2 minutes, most of it `next build`
E2E_SKIP_BUILD=1 bun run test:e2e     # reuse the last build while only the tests change
bun run test:e2e:ui                   # Playwright's UI mode
bun run test:e2e e2e/admin.e2e.ts    # one file; --project=desktop skips the phone run
```

The tests start their own server, so `bun run dev` can keep running on :3000:

- [e2e/serve.sh](e2e/serve.sh) builds the app into `.next-e2e` (`NEXT_DIST_DIR`) and runs
  `next start` on http://localhost:3100.
- Its database is `tli_e2e` on the dev PostgreSQL (`E2E_DATABASE_URL` to change it). It is
  dropped, recreated and migrated at every start ([e2e/reset-db.ts](e2e/reset-db.ts)); the name
  must contain `e2e`. Tests make their own users and courses with unique names, through the
  screens or with Prisma ([e2e/helpers/db.ts](e2e/helpers/db.ts)).
- Emails go to an outbox: with `EMAIL_OUTBOX_DIR` set and no `EMAIL_SERVER`, every message is
  also written there as JSON ([src/lib/email.ts](src/lib/email.ts)), and the tests read the magic
  links from it. Under `next start` (NODE_ENV=production) it also needs `TLI_E2E=1`, so it can't
  be switched on in production by one stray variable. It also works with `bun run dev`.
- The Toastmasters API (`TM_API_URL`) is a stub with two clubs ([e2e/tm-api-stub.ts](e2e/tm-api-stub.ts)).
- `ADMIN_EMAILS` is `admin@example.test`.

Reports and traces of failed tests go to `playwright-report/` and `test-results/`
(`bunx playwright show-report`). Pull requests run the suite in `.github/workflows/quality.yml`.

## Deployment

Every push to `main` is checked, built into a Docker image, smoke-tested against a throwaway
PostgreSQL and deployed to https://tli.devinpearson.me. See [deploy/README.md](deploy/README.md).
