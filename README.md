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

## Magic links in development

When `EMAIL_SERVER` is not configured, sign-in links are printed to the terminal running `bun run dev`.

## Lesson video sources

Admins can configure each lesson as either:

- `Vimeo`: paste a public Vimeo video ID
- `Local video URL`: provide a direct path like `/videos/officer-training.mp4`

For local files, place videos under `public/videos/` so they are served by Next.js and play through `video.js`.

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
- `bun run ci` — type-check, Biome check and unit tests (what CI runs before deploying)
- `bun run check:fix` — apply Biome lint fixes and formatting
- `bun test` — unit tests (`src/**/*.test.ts`)
- `bun run db:up` / `db:down` — start or stop the local PostgreSQL
- `bun run db:migrate` — create/apply migrations in development (`prisma migrate dev`)
- `bun run db:seed` — seed the sample course
- `bun run db:studio` — inspect the database

## Deployment

Every push to `main` is checked, built into a Docker image, smoke-tested against a throwaway
PostgreSQL and deployed to https://tli.devinpearson.me. See [deploy/README.md](deploy/README.md).
