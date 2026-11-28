# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

For example: `middleware.ts` is now `src/proxy.ts` (Next.js 16 renamed the convention).

# TLI repository facts

- **What it is:** the Toastmasters Leadership Institute LMS. Learners register with their member
  details, watch Vimeo or local video lessons, resume where they left off and complete courses
  (watch thresholds plus attestation). Admins manage courses and export progress reports.
- **Toolchain:** Bun (`bun install`, `bun run …`, `bun test`) and Biome. There is no npm lockfile
  and no ESLint; don't add them back. Node runs `next build` and the production server.
- **Database:** PostgreSQL through Prisma 7 with `@prisma/adapter-pg` ([src/lib/prisma.ts](src/lib/prisma.ts)).
  Local database: `bun run db:up` (compose.dev.yml, port 5434). Change the schema in
  `prisma/schema.prisma`, then `bun run db:migrate --name <change>`; migrations are forward-only
  and committed. Production applies them at container start.
- **Auth:** Auth.js magic links, JWT sessions. Route access rules live in the `authorized`
  callback in [src/lib/auth.config.ts](src/lib/auth.config.ts); `src/proxy.ts` runs the full
  setup from `src/lib/auth.ts`, whose jwt callback re-checks the user once a minute and ends the
  session of a deleted account. Public API routes (`/api/health`, `/api/register`,
  `/api/auth/*`) must be listed in `authorized`.
- **Registration:** `/api/register` only stores a `PendingRegistration`; the `User` is created in
  the adapter's `createUser` (src/lib/auth.ts) when the emailed link is used. Registration and
  sign-in must give the same answer whatever is already registered; differences belong in the
  email ([src/lib/registration.ts](src/lib/registration.ts)).
- **Pure logic** (course completion, progress, durations) is in [src/lib/courses.ts](src/lib/courses.ts)
  with tests beside it. Keep rules there, not in route handlers, so they stay testable.
- `src/components/ui` is shadcn-generated and excluded from Biome; regenerate rather than hand-edit.

## Definition of done

1. `bun run ci` passes (type-check, `biome check`, unit tests), and so does `bun run test:db`
   (route handlers against PostgreSQL: `TEST_DATABASE_URL=postgresql://tli:tli@127.0.0.1:5434/tli_test`,
   database created once with `docker exec tli-dev-db-1 createdb -U tli tli_test`; see README).
   Changes to the main journeys (registration and sign-in, lessons, quizzes, completion and
   certificates, the course editor, reports, access rules) should also pass `bun run test:e2e`
   (Playwright, `e2e/`; its own server on :3100 and database `tli_e2e`, so it runs beside
   `bun run dev`; see README, "End-to-end tests"). Prefer role and label selectors there.
2. New logic has unit tests (`*.test.ts` next to the code, `bun:test`). Rules that depend on the
   database or a route's answers get a test in `tests/db/*.dbtest.ts` (helpers in
   `tests/db/helpers.ts`; `signIn(user)` sets what `auth()` returns).
3. Schema changes come with a migration.
4. Deployment changes keep [scripts/docker-smoke-test.sh](scripts/docker-smoke-test.sh) passing and
   [deploy/README.md](deploy/README.md) accurate.
