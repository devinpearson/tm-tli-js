# TLI improvement backlog

Written 26 November 2026 from a read-through of the whole app, compared against what established
LMSs (Moodle, Canvas, TalentLMS, LearnDash, Thinkific) offer and against what a Toastmasters
district actually needs from officer training.

Each task is sized for one sub-agent: it names the problem, the files to start from, and what
"done" looks like. Every task also has to meet the definition of done in [AGENTS.md](../AGENTS.md)
(`bun run ci` passes, new logic has tests, schema changes ship a migration).

**Running tasks in parallel:** tasks in the same wave don't touch the same files unless the
"Conflicts" line says so. Tasks that change `prisma/schema.prisma` each add a migration; run
those one at a time, or rebase and regenerate the migration before merging.

Sizes: **S** under half a day, **M** about a day, **L** several days.

## Wave 1: trust in the completion record

The app exists to say "this officer completed the training". These are the gaps in that claim.

**Status, 26 November 2026: done and verified in the browser and against the Docker image, except
the items listed here.**

- 1.1: one known gap. Two requests for _different_ lessons sent at the same instant can each be
  credited the same stretch of time; closing it needs a per-learner lock in
  `src/app/api/progress/route.ts`. A learner can also still let time pass without the video
  playing: the server can only check the clock, not the screen.
- 1.3: an admin can still demote themself while another admin remains (the last admin and
  `ADMIN_EMAILS` admins are protected). A demoted admin may see the Admin link until they next
  sign in; it now sends them to the dashboard.
- 1.5: the account is now created only when the emailed link is used, and neither registration
  nor sign-in reveals what's registered (`PendingRegistration`, `src/lib/registration.ts`). Still
  open: the CSP is static with `'unsafe-inline'` (a nonce-based one would go through
  `src/proxy.ts`), and the rate limits are in memory and reset on each deploy.
- 1.6: links are checked when saved. Links stored before this change aren't re-checked or cleaned.

### 1.1 Stop the progress API from being credited without watching (M) — done

- **Problem:** `src/app/api/progress/route.ts` trusts the browser. One POST with
  `currentPosition` equal to the lesson's duration sets `playedSeconds` to the full duration, so a
  lesson can be completed without playing it. Separately, `playedDelta` (up to 30 seconds a call)
  isn't checked against real time, so repeated calls add up faster than the clock. (Found by
  reading the code, not by exploiting it.)
- **Do:** credit at most the wall-clock time since the lesson's last progress update (plus a small
  allowance), remove the "position at the end means fully played" shortcut, and refuse progress on
  unpublished courses. Keep the rule in `src/lib/courses.ts` or a new pure module so it's testable.
- **Done when:** unit tests show a single end-position POST and a burst of rapid POSTs can't
  complete a lesson, and normal playback (including pause and resume) still reaches 100%.

### 1.2 Decide and enforce a playback-speed policy (S) — done: normal speed only

- **Problem:** watch time is wall-clock time. At 2x speed a learner reaches the end with half the
  credit, and nothing explains why the lesson isn't complete.
- **Do:** either cap the players at 1x (video.js `playbackRates`, Vimeo `speed: false`, YouTube
  `onPlaybackRateChange` reset), or count video time instead of wall time. Tell the learner which.
- **Conflicts:** 1.1 (same progress rule). Do after it.

### 1.3 Role changes must take effect immediately (S) — done

- **Problem:** the `jwt` callback in `src/lib/auth.ts` only re-reads the user's role at sign-in.
  A demoted admin keeps admin access until their token expires. An admin can also demote
  themself or the last admin (`src/app/api/admin/users/route.ts`), and anyone in `ADMIN_EMAILS`
  is silently re-promoted at next sign-in.
- **Do:** re-check the role from the database for admin routes and admin APIs (one shared
  `requireAdmin` helper instead of the six copies), block removing the last admin, and show in
  the users panel which admins come from `ADMIN_EMAILS`.
- **Done when:** a demoted admin's next admin request is refused, with a test.

### 1.4 API requests should get JSON errors, not a login redirect (S) — done

- **Problem:** `src/lib/auth.config.ts` redirects every signed-out request to `/login`,
  including `/api/*`. The players' `fetch("/api/progress")` then follows the redirect, gets HTML
  and fails silently, so a learner whose session expired mid-video loses progress without a word.
- **Do:** return 401 JSON for `/api/*`; in `use-video-progress.ts` show "You've been signed out"
  with a sign-in link when a save returns 401.
- **Conflicts:** `auth.config.ts` and its test.

### 1.5 Rate limiting, security headers and registration hardening (M) — done

- **Problem:** no rate limits on `/api/register` or magic-link requests (email flooding, account
  squatting on someone else's member number), no CSP or other security headers (robertrules has
  them), and registration tells callers whether an email is already registered.
- **Do:** per-IP and per-email limits, security headers in `next.config.ts` (the CSP must allow
  Vimeo and YouTube frames), and only create the account once the emailed link is used.
- **Done when:** `scripts/docker-smoke-test.sh` checks the headers and the limits have tests.

### 1.6 Validate admin-entered URLs (S) — done

- **Problem:** module and lesson `resourceUrl` and `videoUrl` accept any string and are rendered
  as links, including `javascript:` URLs.
- **Do:** allow only `/…` paths and `https://` URLs in the Zod schemas of the admin APIs.

## Wave 2: what a district needs out of it

**Status, 26 November 2026: 2.1, 2.2, 2.3 and 2.5 are done and were checked together in the
browser (choose a club, complete an officer-training course, see it on the Clubs report, view and
download the certificate, verify it signed out, retake it for a new round). 2.4 and 2.6 followed
and are done too: wave 2 is complete.**
Foundation shared by all of them: `CourseCompletion` (one row per completion, with a snapshot of
the learner's club and role) written by `completeCourse` in `src/lib/completions.ts`, and
`TrainingRound`. Notes:

- 2.1: rounds are compared in `TLI_TIME_ZONE` (default UTC; set it to the district's). A person
  counts once per club per round, under their latest role in that round.
- 2.2: clubs chosen during an API outage are saved with just the number until the person next
  saves their profile; nothing re-checks them on its own.
- 2.3: the PDF uses standard fonts, so accents in names are simplified in the PDF (the web page
  shows them exactly). Make sure `AUTH_URL` is the public URL, because verify links use it.
- 2.4: the progress report lists one row per learner per course, computed in SQL (tests prove it
  matches `computeCoursePercent`), paginated, with a streamed CSV. Resets and role changes write
  to the audit log at `/admin/audit`. Learners who never opened a course no longer appear.
- 2.6: emails share one sender and template (`src/lib/email.ts`, `src/lib/email-templates.ts`).
  Completion emails go out after the transaction commits. Reminders run from
  `POST /api/cron/reminders` with `CRON_SECRET` (a host cron line is in `deploy/README.md`) and
  carry one-click unsubscribe links. Still needed on the server: `CRON_SECRET` in `secrets.env`,
  the cron line, and `EMAIL_SERVER`; without it every email, sign-in links included, is only
  written to the container log.

### 2.1 Training rounds and the club-officer report (L) — done

- **Problem:** Toastmasters counts officers trained per club in two training periods a year for
  Distinguished Club Program goal 9 (confirm the exact dates with the district before building). The app has one free-text
  `termLabel` and progress that never resets, so it can't answer "which clubs have four or more
  officers trained this round?", which is the question a district is asking.
- **Do:** model training rounds (name, start, end), tie completions to a round, and add a report
  by club: officers trained out of seven, by role, with CSV export. Ask the `area-director` and
  `division-director` agents what they need on that page before designing it.
- **Schema change.**

### 2.2 Validate clubs against the Toastmasters data (M) — done

- **Problem:** club number and district are free text at registration, so reports group typos as
  separate clubs.
- **Do:** look clubs up through the tm-reports API (sibling repo `tm-scrapper`,
  https://tm-api.devinpearson.me): search by name or number at registration and on the profile,
  store the canonical club number (no leading zeros) and fill in district, division and area.
- **Done when:** registration can't save a club that doesn't exist, with the API mocked in tests.

### 2.3 Completion certificates (M) — done

- **Problem:** finishing a course produces a date on a page and nothing a learner can show or a
  district can check.
- **Do:** a certificate page and PDF (name, course, date, round) with a verification code and a
  public `/verify/<code>` page. Every mainstream LMS has this.
- **Schema change** (certificate code on `CourseProgress`).

### 2.4 Reports that scale and say more (M) — done

- **Problem:** `getReportData` in `src/lib/queries.ts` loads every user with all their lesson
  progress; without a course filter it reports an arbitrary first course; CSV cells aren't
  protected against formula injection; resetting a learner's progress leaves no trace.
- **Do:** paginate and aggregate in SQL, one row per user per course, escape CSV cells that start
  with `= + - @`, and record who reset what in an audit table.
- **Conflicts:** 2.1 (reports page). Do after it.

### 2.5 Admin overview with real numbers (M) — done

- **Do:** on `/admin`, show enrolled, in progress and completed per course, completions over
  time, and drop-off per lesson (where learners stop). Use the `dataviz` skill for the charts.

### 2.6 Reminder and completion emails (M) — done

- **Problem:** the only email is the sign-in link, sent as plain unbranded HTML that says the link
  "expires soon" (it's 24 hours).
- **Do:** a shared branded template; a completion email with the certificate link; a reminder to
  learners who started but haven't finished, sent by a script the server can run on a schedule,
  with an unsubscribe setting on the profile.
- **Depends on:** 2.3 for the certificate link.

## Wave 3: building courses

**Status, 26 November 2026: wave 3 is complete.** Uploads live on a Docker volume on the server
(decided 26 November 2026).

- 3.4: lessons are VIDEO, READING (Markdown, rendered with react-markdown, raw HTML skipped) or
  QUIZ (single or multiple answer, pass mark, optional attempt limit). A reading is complete when
  marked read, a quiz when passed (`LessonProgress.completed`; the best score is kept in
  `percentComplete`); either counts 100% or 0% towards the course percent, in
  `src/lib/courses.ts` and the report SQL alike. Estimated time: reading at 200 words a minute,
  2 minutes per quiz. Grading is in `src/lib/quiz.ts`; correct options are only shown once the
  learner has passed or used every attempt. Quiz pass rates are on /admin/reports.
- 3.3: the editor is split into `src/components/admin/course-editor/`. Everything saves itself
  (fields on blur, checkboxes and ordering at once), with a per-section saved state. Modules and
  courses can be deleted (audited), modules and lessons reordered by drag, keys or buttons, and
  admins can preview drafts (no progress recorded, attestation and retake refused).
- 3.2: durations are read from Vimeo (oEmbed via the server), YouTube (hidden player) and MP4
  files, shown as m:ss and still editable.
- 3.1: MP4 (500 MB), PDF and Office documents (25 MB) and PNG/JPEG (10 MB), recognised from
  their bytes, streamed to the `tli_uploads` volume and served to signed-in users with range
  requests. Admin page at `/admin/uploads`. On the server, nginx must allow large bodies on
  `/api/admin/uploads/file.upload` and backups must include the volume (`deploy/README.md`).
- 3.5: courses can target officer roles; learners see "Recommended for your role" first and
  every course stays open to all. Admins see completion among the target audience.
- 3.6: completed learners stay Completed at 100% (pages, reports, lesson locking) after a course
  changes; the editor shows how many learners a stricter requirement affects before saving.

### 3.1 Uploads instead of files baked into the image (L) — done

- **Problem:** local videos and downloads must be placed in `public/`, which is part of the
  Docker image and read-only in production. An admin can't add an MP4 or a PDF without a deploy.
- **Do:** upload from the editor to object storage (Cloudflare R2 or S3-compatible), store the
  URL, and serve video with range requests. Update `deploy/compose.yml`, `deploy/README.md` and
  the editor hints that currently tell admins to copy files into `public/`.

### 3.2 Fill in lesson duration automatically (S) — done

- **Problem:** duration is typed by hand in seconds and a lesson with 0 can never be completed.
- **Do:** read it from the video when the admin enters the link: Vimeo oEmbed, the YouTube player
  API's `getDuration()`, and MP4 metadata. Keep the field editable, in minutes and seconds.
- **Conflicts:** `course-editor.tsx`.

### 3.3 Finish the editor (M) — done

- **Problem:** modules can't be deleted or reordered and courses can't be deleted from the UI
  (the APIs exist); lessons have `resourceUrl` and `resourceLabel` columns with no fields to set
  them; deleting a lesson has no confirmation; course settings need a Save button while modules
  and lessons save on blur, with no "saved" signal.
- **Do:** add the missing controls with confirmations, drag-and-drop ordering, one consistent
  save model with a visible saved state, and an admin preview of unpublished courses. Split the
  870-line `course-editor.tsx` into settings, module and lesson components first.
- **Conflicts:** 3.2 and 3.4. Do this one first.

### 3.4 Lessons that aren't videos, and quizzes (L) — done

- **Problem:** a lesson is exactly one video. Good officer training mixes short readings,
  downloads and a knowledge check; every LMS above has quizzes.
- **Do:** lesson types "reading" (Markdown) and "quiz" (multiple choice, pass mark, retries),
  with completion rules for each in `src/lib/courses.ts`. Ask the `club-exco-member` agent which
  checks are worth having per officer role.
- **Schema change.**

### 3.5 Courses for specific roles (M) — done

- **Problem:** every learner sees every course. A Treasurer and an Area Director need different
  training.
- **Do:** let a course target officer roles (from `OFFICER_ROLES` in `src/lib/constants.ts`),
  show "recommended for you" first on the dashboard, and report against the targeted audience.
- **Schema change.**

### 3.6 Protect completions when a course changes (M) — done

- **Problem:** editing a published course (a new required lesson, a longer duration) changes the
  percentages of people who already completed it.
- **Do:** completed stays completed; show admins how many learners an edit affects before saving.

## Wave 4: the learner's experience

**Status, 26 November 2026: wave 4 is complete.** Before launch the district must review the
draft Terms of Use and Privacy notice (`src/app/terms`, `src/app/privacy`): they carry a visible
draft note and "[District to confirm: …]" markers; set `LEGAL_IS_DRAFT = false` in
`src/lib/legal.ts` when done. Notes:

- 4.1: landing page, Terms and Privacy, footer everywhere, consent recorded at registration
  (`TERMS_VERSION`), "Download my data" and "Delete my account" on the profile. Existing users
  aren't yet asked to accept a new terms version (`hasAcceptedCurrentTerms` exists for that).
- 4.2: loading skeletons, error pages with a support reference (the digest, findable in the
  logs) and section not-found pages. A missing course answers HTTP 200 with the not-found page,
  because the section's loading state starts the stream before `notFound()` runs.
- 4.3: the course page lists what's left in plain words; lesson pages update in place when a
  lesson completes. Attesting reloads the page (a soft refresh was unreliable under load).
- 4.4: captions (WebVTT uploads) for MP4 lessons, transcripts, accessibility fixes, axe checks in
  the end-to-end tests (no known violations) and a Lighthouse gate in the deploy workflow.
  Not done: a full manual WCAG 2.2 pass (focus order in the mobile sheet, target sizes).
- 4.5: installable (manifest, icons), dark mode following the system with a toggle.

### 4.1 Landing page, terms and privacy (M) — done

- **Problem:** `/` redirects straight to the login form; there's no page saying what this is, and
  no privacy notice although the app stores names, emails and member numbers (POPIA and GDPR).
- **Do:** a public landing page, Terms of Use and Privacy pages and a site footer (tm-contest
  did the same in its commit `dfb3545`), consent at registration, and "download my data" and
  "delete my account" on the profile.
- **Conflicts:** `auth.config.ts` (public routes) with 1.4.

### 4.2 Loading, error and not-found states (S) — done

- **Problem:** there are no `loading.tsx`, `error.tsx` or `not-found.tsx` files, so slow pages
  show nothing and failures show the framework default.
- **Do:** add them for the learner and admin sections (read the Next.js 16 docs in
  `node_modules/next/dist/docs/` first, as AGENTS.md requires).

### 4.3 Tell the learner what's left (S) — done

- **Problem:** `evaluateCourseCompletion` already produces the reasons a course isn't complete,
  but the course page only shows a percentage. The lesson page also doesn't refresh when a video
  finishes, so "Up next" and the lesson list stay stale until a reload.
- **Do:** show the outstanding requirements on the course page, and refresh the lesson page's
  server data when a lesson completes (the players already accept `onProgressUpdate`).

### 4.4 Accessibility and captions pass (M) — done

- **Do:** audit with Lighthouse and a screen reader against WCAG 2.2 AA; add caption tracks
  (`.vtt`) for MP4 lessons and a transcript field per lesson; check focus order in the mobile
  lesson sheet. Add a Lighthouse gate to the deploy workflow as robertrules has
  (`scripts/lighthouse.sh`, `lighthouserc.json`).

### 4.5 Installable, with dark mode (S) — done

- **Do:** web app manifest and icons so it installs on a phone, and a dark theme (the shadcn
  tokens are already in `globals.css`).

## Wave 5: engineering safety net

**Status, 26 November 2026: wave 5 is done in this repo; 5.4 is written but not run.**

- 5.2: Playwright (`bun run test:e2e`, `e2e/`): the learner, admin and access journeys plus axe
  checks, against a production build on :3100 with its own database (`tli_e2e`) and an email
  outbox. Runs on pull requests in `quality.yml`.
- 5.4: `playbooks/configure-tli.yml` on branch `feat/configure-tli` of the ansible repo (worktree
  `~/projects/ansible/hetzner-configure-tli`): secrets, `app.env`, nginx with TLS and large
  uploads, the reminder timer and monitoring. Still to do by the owner: create
  `vault_tli.yml` (admins, SMTP), add `/var/lib/docker/volumes/tli_uploads/_data` to
  `db_backup_paths` in `configure-db-backups.yml`, and run the playbooks.
- 5.5: JSON logs with redaction (`src/lib/logger.ts`), `onRequestError` in
  `src/instrumentation.ts`, and production never logs whole emails unless
  `EMAIL_LOG_BODIES=true`.

Earlier: 5.1 and 5.3. `bun run test:db` runs 48 route tests against
a separate PostgreSQL database (`tests/db/`); `quality.yml` runs `ci` and the database tests on
pull requests, and the deploy workflow's check job runs them too (neither workflow has run on
GitHub yet: the repo has no remote). Not yet covered by database tests: Auth.js account creation,
profile, club search, the reminder cron, rounds and clubs admin, and the course editor routes.

### 5.1 API tests against a real database (M) — done

- **Problem:** the 44 unit tests cover pure logic only. No route handler is tested, and the
  deploy workflow's check job has no database.
- **Do:** tests for register, progress, attestation and the admin APIs against PostgreSQL (a
  service container in `.github/workflows/deploy.yml`, as tm-contest does with
  `TEST_DATABASE_URL`).

### 5.2 End-to-end tests of the main journeys (M) — done

- **Do:** Playwright, as in tm-contest (`playwright.config.ts`, `e2e/`): register, sign in with
  the logged magic link, watch a local lesson to completion, attest, and see the completion in
  the admin report; plus an admin building a course.

### 5.3 A pull-request check (S) — done

- **Problem:** `bun run ci` only runs on pushes to `main`, as part of the deploy.
- **Do:** a `quality.yml` workflow for pull requests, as tm-scrapper and reports have.

### 5.4 Server setup and backups (M) — written, not run

- **Do:** write `playbooks/configure-tli.yml` in `~/projects/ansible/hetzner` from
  `configure-tm-contest.yml` (stack folder, `secrets.env`, nginx, TLS, port 8095, monitoring of
  the `tli` container), and add the database to `configure-db-backups.yml`.
- **Outside this repo.** Needs the SMTP details for `EMAIL_SERVER` from the owner.

### 5.5 Structured logs and error reporting (S) — done

- **Do:** one logger with request context in place of scattered `console.error`, and a clear log
  line when a magic link can't be sent.
- **Done:** `src/lib/logger.ts` (JSON lines in production, redacted; `LOG_LEVEL`), used by the
  route handlers and libraries; `src/instrumentation.ts` logs unhandled server errors with their
  digest; sign-in email failures are logged without the address or link. Left: `src/lib/email.ts`
  still prints whole emails with `console.log` when `EMAIL_SERVER` is unset (deploy/README.md,
  "Logs"). Since fixed: production prints whole emails only with `EMAIL_LOG_BODIES=true`.

## Wave 6: from the persona walk-through (26 November 2026)

Three personas used the app in the browser with realistic demo data (two Durban clubs in Area
D01, a current round, a Treasurer course with a video, a reading and a quiz), and three persona
agents described what each would expect before seeing it:

- **Thandi**, a newly elected Club Treasurer, on her phone: registers from a WhatsApp link,
  completes her course in short bursts, wants to know her training counted.
- **Sipho**, Area Director for five clubs (an ordinary learner account): wants to know which of
  his clubs are short of trained officers, and to nudge them before the round ends.
- **Priya**, the district training lead (admin): answers "how many clubs have 4 of 7 trained?"
  for the District Director, credits in-person training, prepares next year's courses.

What worked well: club search at registration, consent, the recommended course for the role,
the course's "what's left" list, lesson locking and unlocking in place, quiz feedback, the
certificate naming the round, the Clubs report's per-role view, and the phone layout throughout.

### 6.1 Quick fixes for learners (S each) — done 26 November 2026

1. **Dead end after the last lesson.** When the final lesson is done there is no "Up next" and
   no prompt to confirm the attestation; a learner can leave thinking they've finished. Point the
   last lesson at the attestation ("Finish: confirm and get your certificate").
2. **First visit reads as a return.** The dashboard says "Welcome back" and "Continue where you
   left off" at 0% on someone's first visit. Use "Welcome, <first name>" and "Start here".
3. **Courses for everyone are filed under "Other courses".** A course with no target roles that
   counts for officer training applies to every officer, so it belongs with the recommended ones.
4. **"Did it count?"** Nothing says a course counts for the current round or when the round ends.
   Show "Counts for officer training in <round> (ends <date>)" on officer-training courses and
   their completion, and the current round with its end date on the dashboard.
5. **Stale term placeholder.** Registration suggests "2025-2026" in November 2026; derive it from
   the Toastmasters year (July–June).
6. **After registering**, the screen is titled "Sign in" and doesn't show the address the link
   went to. Show it, with "Wrong address? Register again" and "Not there? Check spam".
7. **Quiz explanations give answers away** after a failed attempt, under a note promising the
   answers appear only after passing. Tell authors in the editor that explanations are shown
   after every attempt.
8. **Sharing a certificate**: officers send it to their President on WhatsApp. Add a Share
   button (the phone's share sheet) beside Download PDF.

### 6.2 Area and Division Director views (L) — done 27 November 2026

Sipho is sent back to his dashboard from /admin/clubs; the only way to see his clubs is full
admin, which also lets him edit courses, promote users and read the audit log. Give admins a way
to assign a person as Area or Division Director of a district/division/area (or derive it from
the Toastmasters leadership data), and give them a read-only view of the Clubs report and
officer roster for their scope only: no other areas' names, no quiz scores, no admin tools.

Built: admins grant leader access (Area, Division or whole district) on the new user page
(/admin/users/[id]), audited. Leaders get "My area" / "My division" in the learner nav and
/leader: their clubs only, per-role statuses, an area breakdown for divisions, a CSV without
member numbers, and the same reminder and WhatsApp actions. Scopes are read from the database on
every request; whether a club is inside a scope comes from the reports API's listing (else TLI's
records), never the request (src/lib/leader-scopes.ts).

### 6.3 Clubs report that shows who to chase (M) — done 27 November 2026

- List every club in the scope, including clubs with nobody trained yet (from the reports API's
  club list for the district), not only clubs with a completion.
- Per role: trained, in progress (registered and started), registered, or not registered; "needs
  N more" and "at risk" (0–3 of 7) first.
- A "Remind outstanding officers" action per club: an email to registered officers who haven't
  finished, rate-limited and logged, plus a copyable WhatsApp message.

Built: src/lib/club-status.ts (statuses, at-risk order, CSV, beside Toastmasters' own
officer-trained count for the round's period) and src/lib/club-reminders.ts (one reminder per
club every 3 days in the open round, opted-out officers skipped, ClubReminder row and audit
entry). Not yet: the e2e stub has no /api/district routes, so e2e sees "official list
unavailable"; the unsubscribe page still speaks of course reminders.

### 6.4 Club officers see their own club (M) — done 27 November 2026

A Club President wants to see which of their seven officers have finished this round (names and
done / not done only, no scores) and how many more the club needs.

Built: /club ("My club" in the sidebar, a dashboard card and a profile link on phones) for anyone
whose profile has a club and one of the 7 club officer roles: the round, "N of 7, needs M more",
each role with first name and last initial and Done / Started / Not started / Nobody registered,
and a copyable WhatsApp message. No emails, member numbers or scores leave the server
(src/lib/my-club.ts). Club membership is self-declared on the profile, which is why it shows so
little.

### 6.5 In-person training and official records (M–L) — done 27 November 2026

Officers trained at a TLI event must be credited without redoing the videos: an admin marks a
person (or uploads an attendance list) as trained for a round, with a reason, audited. Export a
reconciliation list to compare with the official Toastmasters record.

Built: TrainingCredit (one per person per round, club and role snapshot, reason, audited) added
on the admin user page or from an attendance list at /admin/clubs/attendance (check, then
confirm). Credits count as trained everywhere club status is shown ("Trained (in person)") and
stop reminders. /admin/clubs exports a reconciliation CSV per club (TLI online, in person, total,
Toastmasters' count, status) and a per-person list for submitting to Toastmasters. Not yet: a
credited learner's own dashboard doesn't mention the credit.

### 6.6 Round status on the admin overview (S) — done 27 November 2026

The overview shows enrolments and completions but not the question asked every month: clubs at
4 of 7 this round, clubs at risk, and days left in the round.

Built: a "Current round" section on /admin (src/lib/round-overview.ts): days left with a notice
in the last 14 days, clubs at 4 of 7 of all listed clubs, clubs at risk, roles trained online and
in person, the five clubs furthest from the goal and a link to the Clubs report. It streams in
behind a skeleton so the reports API doesn't hold up the page.

### 6.7 Users admin at district scale (M) — done 27 November 2026

No search or paging (it lists everyone), club numbers without names, and no page for one person
(their training history, correcting club or role after club elections, merging duplicates).

Built: /admin/users searches name, email, member number and club in the database, with filters,
sorting and 50 per page in the URL. The person page adds training history, a club and role
editor (audited; past completions and credits keep their snapshot) and "Merge another account
into this one" (preview, type the duplicate's email, one transaction, audited;
src/lib/user-merge.ts). Not yet: a merged course that now meets every requirement completes on
the learner's next progress save, not at merge time.

### 6.8 Course preparation for the next round (M each) — done 27 November 2026

Duplicate a course (with its quizzes and role targets) for next year; shared modules across role
courses; scheduled publish and unpublish; a round-end snapshot with a one-page summary export.

Built: "Duplicate for next year" (deep copy, unpublished, audited); "Copy a module from another
course" instead of live sharing, which would mix progress and completion rules between courses;
"Publish on" / "Unpublish on" applied by POST /api/cron/publish (CRON_SECRET; the server timer
must call it hourly, see deploy/README.md); "Save round result" (RoundSnapshot) with a printable
one-page summary at /admin/rounds/[id]/summary and a CSV.

### 6.9 Smaller items — done 27 November 2026

- More than one officer role per person (small clubs double up), and both roles counted.
- A video's length and approximate data use on the lesson page, for people on mobile data.
- A district-leader track: Area and Division Directors' own training rolled up for the 85% target.

Built: up to 3 additional officer roles (registration, profile, admin editor), snapshotted on
completions; one person counts for each role they hold. Video lessons show length and about how
much mobile data they use. /admin/leaders rolls up district leaders' training against 85%, with a
CSV. Not yet: in-person credits count for one role; completions from before this change count for
the main role only.

## Wave 7: second persona walk-through (27 November 2026)

Three new personas used the app in the browser after wave 6, with demo data (Durban Umgeni and
Durban North in Area D01, a current round, an officer-training course with a video, a reading and
a quiz, and an Area Director course), and two persona agents described what they'd expect first:

- **Nomsa**, newly elected Club Secretary who also covers Treasurer at a small club, on her phone
  and prepaid data: registers with both roles, does her course, checks her club.
- **Rajesh**, Division D Director (21 clubs in 4 areas) with leader access: wants to know where to
  step in before the round ends, and to coordinate with his Area Directors.
- **Lerato**, the district's Program Quality Director (admin): round status, district leaders'
  training, tidying users before the round closes.

What worked well: registering with two roles (the "Also hold another role?" section is clear and
optional), My club counting one person for both roles (3 of 7), the video size in the course
outline, the quiz and attestation flow, the leader view's scope and area breakdown, the current
round on the admin overview, and filtering users by club.

### 7.1 Put the clubs you can act on first (M) — done 27 November 2026

Rajesh's best opportunity (Durban Umgeni: needs 1 more, the President is part-way through) is the
last of 21 clubs, below 18 clubs with nobody on TLI, each showing seven "Not registered" rows and a
Remind button that has nobody to email. The admin overview's "Furthest from the goal" is five clubs
at 0/7 picked alphabetically.

- Lead with "Act now": clubs where someone registered hasn't finished, and clubs 1–2 short.
- Collapse clubs with nobody on TLI into one compact list ("15 clubs have nobody on TLI yet") with
  the registration link to share; show their seven roles only on request.
- Hide or disable Remind where there's nobody to remind.
- On the overview, show the clubs closest to the goal, and label areas with their division ("D01",
  not "Area 01": every division has an Area 01).

### 7.2 Reminders that leaders can see and coordinate (M) — done 27 November 2026

- Show a preview before sending: who gets it (names and roles) and the message, sent in the
  leader's name.
- After sending, the button should say "Reminded just now by you · again from 30 Nov" and be
  disabled, instead of staying live with "Reminder sent to 1 officer".
- A short note per club, visible to the club's leaders and admins ("AD called Tuesday, President
  away until the 10th"), so Area and Division Directors don't double-message officers.

Built (7.1 and 7.2): the Clubs report and leader view open with "Act now", then "At the goal",
"Nobody on TLI yet" (one compact list with a registration link and message to share) and "Other
clubs" (src/lib/club-sections.ts); Remind shows only where someone can be reminded; areas read
"Area D01"; the overview lists the clubs closest to the goal. Remind opens a preview of who gets
it and the exact email; afterwards the button reads "Reminded just now by you · again from …".
Each club has notes for admins and its leaders, shown with past reminders as one history
(src/lib/club-notes.ts); learners never see them. Not yet: after a reload the history says how
many officers were reminded, not who.

### 7.3 Make the Toastmasters count trustworthy (S) — done 27 November 2026

"Toastmasters says 3" beside "0/7 on TLI" (and the reverse) has no date and no explanation. Show
when the Toastmasters data is from ("as of 25 Nov", from the reports API's data freshness) and a
one-line reason for a difference: trained in person and not credited, trained on TLI after
Toastmasters' last update, or not yet reported to Toastmasters (link to the reconciliation list
for admins).

### 7.4 Say what a completion counted for (S) — done 27 November 2026

After finishing, Nomsa sees "Counted as officer training for Round 2". She wants to know it counted
for both her roles and what it did for the club: "Counted for Club Secretary and Club Treasurer ·
Durban Umgeni is now 3 of 7, needs 1 more", with a link to My club. The same on the certificate
list. The course page also shows "Completed on Nov 27, 2026" where the rest of the app writes
"27 November 2026".

Built (7.3 and 7.4): Toastmasters' counts show the date of its figures ("as of 27 Nov", from the
reports API's insights.as_of), warn when they are more than 3 days old, and give a one-line reason
when TLI and Toastmasters differ (src/lib/official-count.ts); the reconciliation CSV has both. A
finished officer-training course says what it counted for: "Counted for Club Secretary and Club
Treasurer in Round 2 · Durban Umgeni is now 3 of 7, needs 1 more" with a link to My club, and the
certificate list gives the same in short (src/lib/completion-impact.ts). Learner dates read
"27 November 2026". Certificates, their PDF and /verify now date and round a completion in
TLI_TIME_ZONE too (fixed 28 November 2026 with 7.9), so they agree with club counting near midnight.

### 7.5 Spend less mobile data (S–M) — done 28 November 2026

The size note ("about 3 MB on mobile data") sits below a YouTube or Vimeo player that has already
started downloading its own scripts. Show a still with the length and size and load the player only
when the learner presses play (a click-to-load facade), and give the course page a total ("about
12 MB of video").

Built: YouTube and Vimeo lessons open on a still (YouTube's 10 KB thumbnail, a plain poster for
Vimeo) saying "Play video" or "Resume from 3:12", the length and size, and "Nothing downloads from
YouTube until you press play". Pressing it loads the player and starts playing; the Vimeo player
library is loaded then too. The course page says "Estimated 12 minutes · about 90 MB of video"
(courseVideoDataLabel). Uploaded videos are unchanged: they come from the site and only fetch
their metadata until played.

### 7.6 After registering (S) — done 28 November 2026

The "Confirm your email" screen has no "Send it again" (the sign-in screen does) and still offers
"New here? Create an account" to someone who has just registered. Add the resend and drop the
create-account link there.

Built: the screen has "Send it again" (signing in with an address that has a pending registration
sends the confirmation email again) and no create-account link; the learner e2e test checks both.

### 7.7 Leaders' own training (M) — done 28 November 2026

- On the leader page, show the leader's own training status and, for a Division Director, their
  Area Directors' (names, done or not), with the 85% target.
- A leader's dashboard should show a short division or area summary, and the round banner
  shouldn't talk about "your club's officer training goal" to someone without a club office.
- /admin/leaders only counts leaders registered on TLI, so the 85% has the wrong denominator. Add
  the expected roster (from the reports API if it lists Area and Division Directors, else an
  uploaded list), and a "Remind leaders who haven't finished" action.

Built: the reports API lists divisions and areas but not who leads them, so /admin/leaders now
measures the 85% against positions: one Area Director per listed area, one Division Director per
division, and the district trio (src/lib/leader-roster.ts). People hold a position through leader
access, else through their profile's role and club place; a position with nobody is "Not on TLI"
and counts as untrained, with the registration link to send. Without the API it falls back to
leaders on TLI and says so. No uploaded list was needed. "Remind leaders who haven't finished"
emails each untrained leader the courses still to do, at most once every 3 days each
(LeaderReminder), skipping anyone with reminders off, and writes an audit entry. The leader page
shows the leader's own training and, for a Division Director, their Area Directors with names and
status. Leaders' dashboards get a short summary of their area or division, and the round banner
only says "your club's goal" to club officers.

### 7.8 Spot duplicates and stale officers (S–M) — done 28 November 2026

Two accounts ("Zola Khumalo" and "Zola K", both Club President of Durban North) sit side by side in
the users list with nothing to say they may be one person. Flag likely duplicates (same club and
role, similar names, member numbers that differ only in formatting) with a link to merge, and flag
a club where two people hold the same office (usually stale after elections) with a link to fix the
role.

Built: the users page opens with "To check: …" when there's anything to look at
(src/lib/user-checks.ts). Likely duplicates are member numbers equal once formatting is ignored,
or similar names at the same club (same first name; surnames equal, an initial, a prefix or one
typo apart), with or without a shared office; "Review merge" opens the older account's merge with
the other already chosen and previewed. Clubs where two people hold one office list both with
their registration dates and links to their pages. Flagged rows carry a "Possible duplicate" or
"Shares an office" badge.

### 7.9 Small things — done 28 November 2026

- With five bottom-nav items "Certificates" is cut to "Certifi…"; use a shorter label.
- The course page's estimated time ("4 minutes") differs from the time the admin set (20 minutes)
  with no hint which one is shown.

Built: with five items the bottom bar says "Certs" (its accessible name stays "Certificates"). The
course page says where its time comes from ("Estimated 4 minutes (from the lessons' lengths)"), and
the editor's estimated-time field says what learners see instead ("Not shown: learners see 4
minutes, the total of the lessons' lengths…"). Also: certificates, the PDF and /verify now use the
district's time zone for the completion date and round (formatCertificateDate, findRoundForDate),
so a course finished at 00:30 in Johannesburg is dated that day and counts for the round that day
is in, as club counting already did.

## Wave 8: third persona walk-through (28 November 2026)

Three more personas used the app in the browser after wave 7, with demo data in Area C02 of
District 74 (five real clubs from the reports API, Round 1 finished and Round 2 a day old, an
officer-training course with a video, a reading and a quiz, a VP Education course and an Area
Director course). Two persona agents described what they'd expect first:

- **Pieter**, 62, VP Education of Pinelands Club on a desktop: Club Secretary last round, trained
  then; comes back for Round 2 after the elections to change his role and retrain.
- **Ayesha**, newly appointed Area C02 Director on her phone: five clubs with Toastmasters' Round 1
  counts of 7, 6, 2, 7 and 4; club visits are due.
- **Karin**, the District Director (admin): the round's start, a member's data request, reports
  for the district council.

What worked well: signing in again by email, the course page's "Count this course for Round 2"
with what Round 1 counted for, changing the officer role on the profile without re-registering,
My club naming who is done, in progress or missing, the leader page's Act now order and the
leader's own training card, Toastmasters' count with its date and reason, and the admin's
completion history showing the club and role each completion was earned under.

### 8.1 Bring returning officers into the new round (M) — done 28 November 2026

Pieter's dashboard says "Start here: Area Director: Your First Club Visit", a course for another
role, and lists his core course as "Completed on 10 July 2026" with nothing saying it counted for
Round 1 and not Round 2; only the course page offers "Start again". My club shows him "Not started"
with no sign he was trained last round, which is what he said would make him think the site lost
his record.

- "Start here" never suggests a course for another role; with nothing left for theirs, it
  suggests retaking officer training for the new round, or nothing.
- On the dashboard and course list, an officer-training course completed in an earlier round says
  "Completed in Round 1 · start again to count for Round 2", with the button.
- My club says "Trained in Round 1, not yet this round" for that officer.
- At the start of a round (or when the term changes), ask officers to confirm their role: "Still
  Club Secretary? Update your role after the elections."

Built (src/lib/returning-officer.ts): "Start here" suggests what they've started, then courses for
their role, then courses for everyone, never another role's course. With nothing started, an
officer-training course completed in an earlier round comes first as "Count Club Officer
Training: Core for Round 2" with Start again; the dashboard and course list say "Completed in
Round 1. Start again so it counts for Round 2." with the button. My club says "trained in Round 1,
not yet this round" (completions or in-person credits in the previous round). For the first 45
days of a round, officers registered before it began are asked "Still Vice President
Education?" until they answer "Yes, still …" or save their profile (User.roleConfirmedAt, with a
migration).

### 8.2 Count Toastmasters' figure towards the goal (M) — done 28 November 2026

Pinelands Club finished Round 1 with Toastmasters saying 7 officers trained, but the leader page
says "1/7 trained on TLI · Needs 3 more", counts it among "Clubs needing help", lists it under
"Act now" and offers reminders for a round that has ended. Goal 9 is decided by Toastmasters'
records; TLI only sees its own training.

- A club meets the goal when either count reaches 4; "needs N more" uses the higher of the two,
  with a line saying which.
- The tiles, Act now, closest to the goal and the admin overview use the same rule.
- A finished round shows each club's outcome (met or missed, by whose count) instead of Act now
  and reminder buttons.

Built: each club row has a goal count, the higher of TLI's and Toastmasters' (goalCount in
src/lib/club-status.ts), and "needed" and "meets goal" use it, so the tiles, sections, admin
overview, round snapshots, reminder and WhatsApp texts and the completion note follow. The badge
says "Meets goal by Toastmasters' count" when theirs decided it, and the Clubs CSV gains a "Goal
counted by" column. A finished round lists "Missed goal 9" and "Met goal 9" without reminders, and
its tile reads "Clubs that missed the goal". My club still shows TLI's count only: it makes no
outside call.

### 8.3 Club visits for Area Directors (M) — done 28 November 2026

Ayesha's first job is the club visits: Distinguished Area needs visit reports for at least 75% of
the area's clubs in each round, and she wanted to log what she found ("President new, VPE
unreachable") for her Division Director. Notes exist, but nothing records a visit.

- Mark a club visited in a round (date, and whether the report went to Toastmasters), from the
  club's card on the leader page; it shows in the club's timeline beside notes.
- The leader page says "Visits: 2 of 5 this round, 4 needed for Distinguished Area", and the
  Division Director sees it per area.

Built: a `ClubVisit` table (day, report sent, optional note; src/lib/club-visits.ts). Visits count
in Toastmasters' visit rounds (1 Jul–30 Nov, 1 Dec–31 May), not TLI's training rounds: the leader
page shows the one today is in while the round it shows is open, else the one holding the round's
last day. Leaders record a visit from a club's card ("Record a visit"), see "Visited 12 Nov 2026 ·
report sent" on it and the visit in "Notes and visits", where its author or an admin can mark the
report sent or delete it (audited). A "Club visits" tile gives "2 of 5" with how many Distinguished
Area needs (75%, rounded up); a Division Director's tile counts areas with enough and "By area"
has a Visited column. Route: /api/leader/clubs/visits.

### 8.4 Let club officers remind their own club (S–M) — done 28 November 2026

Pieter, as VP Education, wanted to chase his fellow officers by email, not only the WhatsApp
message. The President and VP Education could send the same "Remind outstanding officers" email
from My club, sharing the per-club limit with leaders so nobody gets it twice.

Built: a club's President or VP Education gets "Remind outstanding officers" on My club, with the
same preview, email, audit entry and per-club limit as leaders and admins
(src/app/api/club/reminders, refused for other officers and other clubs). The sender is never
emailed their own reminder, whoever sends it.

### 8.5 End sessions of deleted accounts (S) — done 28 November 2026

A browser stayed signed in to an account after it was deleted (the demo account from the last
walk-through): sessions are JWTs and nothing checks the user still exists. Someone who deletes
their account, or the duplicate removed by a merge, stays signed in until the session expires.
Check the user on each session refresh and sign out when they're gone.

Built: the jwt callback looks the user up again at least once a minute (src/lib/session-check.ts)
and ends the session when the account is gone; the same lookup keeps the role and name current,
so a role change applies within a minute. The proxy now runs the full Auth.js setup (it runs on
Node in Next.js 16), so the check clears the cookie there and a page never bounces between
/login and /dashboard.

### 8.6 Data requests handled by admins (S–M) — done 28 November 2026

Members who email the district to have their data deleted or sent to them (POPIA) can't be helped
by an admin: only the member can do either, from their own profile. Add both to the admin's user
page, with a typed confirmation for deletion and an audit entry.

Built: a "Data requests" card on the admin's user page. "Download their data" gives the same
file as the profile's "Download my data" (GET /api/admin/users/:id/export, audited as "Member's
data downloaded"); "Delete their account…" needs their email typed (DELETE /api/admin/users/:id),
audited in the admin's name, and returns to Users with a confirmation. Admins delete their own
account from their profile. Both share src/lib/account-data.ts with the member's own routes.

### 8.7 Reports that match the round (S) — done 28 November 2026

The progress report lists Pieter's July completion under "Vice President Education", his role
now, though he earned it as Club Secretary. It has no round filter, though the council asks about
this round, and its dates read "10/07/2026" where the rest of the app says "10 Jul 2026".

- Completed rows show the club and role from the completion, not the current profile.
- Add a round filter (by completion date, in TLI_TIME_ZONE).
- Write dates as everywhere else.

Built: completed rows (and every row when a round is chosen) show the club and roles from the
completion record, marked "When completed". "Completed in round" filters to completions whose day,
in TLI_TIME_ZONE, falls in the round, and the row then shows that completion. Dates read "10 Jul
2026" in the district's time zone, each completion names its round, and the CSV has a Round column
(its dates stay ISO for spreadsheets).

### 8.8 Small things — done 28 November 2026

- The profile says "Member #PN-02345671 · LEARNER": the access level's internal name.
- "Pieter van der Merwe" shows as "Pieter M."; surnames with particles (van der, de, du) should
  give "Pieter v.d. M." or the full surname.
- Ayesha's own club, Nedbank Cape, is listed under "Nobody on TLI yet" though she's registered
  there (as Area Director): say "No officers on TLI yet".
- "Low" after The Grove Club's place is Toastmasters' club status with no explanation.
- A day into Round 2 the admin overview says "Clubs at risk: 123": early in a round, say how long
  it has been running instead of calling every club at risk.
- The admin user page says "Area 02" where every other page says "Area C02".
- After saving the profile, "Profile updated." is easy to miss at the end of a long form.

Built: the profile says "Member #… · Admin" for admins and just the number otherwise; short names
keep surname particles ("Pieter van der M."); the section is "No officers on TLI yet"; club
statuses read "Low membership (under 8 members)", "Suspended by Toastmasters" and so on; for the
first 14 days of a round the overview and Clubs page say "Below the goal so far" with "Round 2
started yesterday" instead of "Clubs at risk"; the admin user page says "Area C02"; after saving,
the button reads "Saved" with "Profile updated." just below it. Also: a finished round's badge
says "Missed by 2" or "Met goal", not "Needs 2 more".

## Wave 9: fourth persona walk-through (28 November 2026)

Three more personas used the app in the browser after wave 8, with demo data in Division C of
District 74 (21 real clubs from the reports API in four areas, Round 1 finished and Round 2 a day
old, a short officer-training course with a video, a reading and a quiz, officers trained or
started at four clubs, two club visits and a note in Area C02). Two persona agents described what
they'd expect first:

- **Sipho**, 34, newly elected Treasurer of The Breakfast Club, on a budget Android phone with
  little data: registered from his VP Education's WhatsApp link, took the course, got the
  certificate.
- **Marlene**, Division C Director on a laptop, with a district council meeting next week and
  first-round club visits due on 30 November: wants one table per area for council and to know
  which Area Directors need a nudge.
- **Lerato**, the Program Quality Director (admin): built a Treasurer course for Round 2 in the
  course editor.

What worked well: registering and signing in on a phone in a few steps; "Start here" going
straight to the officer course; "10 sec video · about 2 MB on mobile data" and the course's
total; progress saved after the video; quiz feedback with the right answer; "Counted for Club
Treasurer in Round 2 · The Breakfast Club Toastmasters is now 1 of 7, needs 3 more"; the leader
page's Area Directors card ("1 of 4 trained, 25%, target 85%"), visits per area, club statuses in
words and Round 1's met/missed view; the course editor's help text, autosave and reading time.

### 9.1 Registering for the first time (S) — done 28 November 2026

Sipho had to know his member number without being told where to find it, the form calls the club
"(optional)" though he's a club officer, and searching "Breakfast" lists breakfast clubs in
Districts 60, 70 and 76 before his own (he found it by number). The club result says "Area 02"
where the rest of the app says "Area C02". The sign-in email doesn't say there's no password or to
open the link in the phone's browser rather than inside WhatsApp or Gmail.

- Say where to find the member number (Toastmasters profile, membership card) beside the field.
- Require the club when a club officer role is chosen; "optional" only for district roles.
- Rank club search results in the district TLI serves (TLI's own district) first; "Area C02".
- One line in the sign-in and confirmation emails: no password; open the link in your browser.

Built: a hint under the member number (membership card, the toastmasters.org profile, or the
club's VPE or Secretary); with a club office chosen the field is "Club" ("Your training counts for
this club") and /api/register refuses a club officer without one; club search asks the reports API
for the district(s) TLI serves first (TLI_DISTRICTS, else the districts in leader access;
src/lib/home-districts.ts) and fills up with the worldwide results; results say "Area C02"; both
link emails say there's no password and to open the link in the browser. The profile form still
lets a club officer clear their club.

### 9.2 Club and role on the certificate (S) — done 28 November 2026

Sipho's certificate names him, the course, the date and the round, but not his club or his role,
which his VP Education and Toastmasters ask about. The completion record has both.

- Print "as Club Treasurer of The Breakfast Club Toastmasters" (the completion's snapshot) on the
  certificate page, the PDF and /verify; nothing when no club was given.

Built on the certificate page and PDF ("as Club Treasurer of The Breakfast Club Toastmasters", from
the completion's snapshot; several offices joined with "and"). Not on /verify: the Privacy notice
promises that page shows only the name, course, date and round, so adding the club and role there
is left as a decision.

### 9.3 A council summary for Division Directors (M) — done 28 November 2026

Marlene's report to council is one row per area: Area Director (and whether they're trained),
clubs at the goal, clubs with no officers on TLI, visits with the 75% line, and a division total.
The page has these in three places ("By area", the tiles, the Area Directors card), the visits tile
doesn't say the first round is due in two days, and "Act now" mixes areas, so she can't see which
Area Director's clubs have had no reminder, note or visit lately.

- One "By area" table: Area Director (trained or not), clubs, at the goal, no officers on TLI,
  visited "2 of 5 (40%, 4 needed)", last follow-up (latest reminder, note or visit), and a
  Division total row; "Copy for council" and a CSV of it.
- Visits: "due 30 November · 2 days left" while a visit round is open.
- Group "Act now" by area for Division Directors (or an area filter that remembers itself).

Built: "By area" on the leader page is the council summary (src/lib/council-summary.ts): per area,
the Area Director and their training, clubs, at goal 9, no officers on TLI, visits "2 of 5 (40%, 4
needed)" and the last follow-up (latest note, reminder or visit, a visit by its day), with a Total
row; "Copy for council" copies it tab-separated with a title line, and "Download this table (CSV)"
is /api/leader/clubs?view=areas. The visits tile adds "Reports due 30 November · 3 days left".
For a Division Director without an area filter, the full club tables (Act now, Other clubs, Missed
goal 9) are split by area.

### 9.4 The leader page early in a round and after it (S) — done 28 November 2026

A day into Round 2 the leader page still says "Clubs needing help: 21" (8.8 fixed only the admin
pages). Willem, Cape Town Club's President, trained in Round 1, but shows as "Registered, not
started" with nothing about last round (My club says so since 8.1). Looking back at Round 1, the
officers who trained in Round 2 show as "Registered, not started": today's status, not the
round's.

- The leader tiles get the admin's early-round wording ("Round 2 started yesterday").
- "Trained in Round 1, not yet this round" for officers trained last round.
- In a finished round, roles not trained say "Not trained in this round", not today's status.

Built: for the first 14 days the leader tile reads "Below the goal so far" with "Round 2 started
yesterday: too early to say which clubs need help". Outstanding officers who trained in the round
before show "(trained in Round 1, not yet this round)" on the leader and admin Clubs pages and in
both CSVs (loadTrainedLastRound from src/lib/my-club.ts, markTrainedLastRound). In a finished round
untrained roles say "Not trained in this round" with nobody listed, on the pages and in the CSVs.

### 9.5 Leader CSV (S) — done 28 November 2026

The leader CSV writes the area as "01" (Marlene pastes it into slides) and has no visits.

- Area as "C01"; add "Visited on" and "Visit report sent" for the visit round shown.

Built: both club CSVs write areas as "C01" (areaCode in src/lib/clubs.ts); the leader CSV ends with
"Visited on" and "Visit report sent" for the visit round the page shows (loadVisitStatuses).

### 9.6 Launching a course (S–M) — done 28 November 2026

Lerato built a Treasurer course, but publishing it tells no one: Treasurers who registered before
it existed only find it if they look. The publishing schedule is in UTC while every other date is
in the district's time zone.

- On publishing a course with target roles, offer "Email the 12 registered Club Treasurers" once
  (reminder emails respected, audited), with a preview like club reminders.
- Schedule in TLI_TIME_ZONE.

Built: a "Tell the Club Treasurers" card on the course editor for courses with target roles. Once
the course is published it shows how many registered learners in those roles haven't opened it
(skipping anyone who has, or with reminder emails off), previews the email (with the course's
objectives and, for officer training, the round's deadline) and sends it once: Course.announcedAt
and announcedByName (migration), claimed before sending, released if every email failed, audited
as "Course announced"; a duplicate isn't announced. The schedule was already in TLI_TIME_ZONE (the
walk-through's dev server had it unset, so it said UTC).

### 9.7 Small things — done 28 November 2026

- The editor's "Add lesson" selects (module, lesson type, video host) have no labels, so screen
  readers announce only the selected value.
- The courses list's "5 of 13 learners have completed it" counts every round; for officer-training
  courses, say how many completed it this round.

Built: the Add lesson fields have visible labels (Module, Title, Lesson type, Video from); they
already had aria-labels, which the walk-through's accessibility tree didn't show. Officer-training
courses on the list add "3 learners have completed it in Round 2." (by the district's time zone).
The list's "How a course is put together" no longer says every lesson is a video.

## Suggested order

1. Wave 1 first: 1.1 and 1.3 are the ones that undermine the completion record.
2. 5.1 and 5.3 early, so everything after lands with tests and a PR check.
3. 2.1 and 2.2 next: they turn the app from a video tracker into the district's training record.
4. 3.3 before any other editor work, then 3.1.
5. The rest by appetite.
