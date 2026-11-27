import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { POST as duplicate } from "@/app/api/admin/courses/[id]/duplicate/route";
import { POST as copyModule } from "@/app/api/admin/courses/[id]/modules/copy/route";
import { PATCH as patchCourse } from "@/app/api/admin/courses/[id]/route";
import {
  POST as saveSnapshot,
  GET as snapshotCsv,
} from "@/app/api/admin/rounds/[id]/snapshots/route";
import { POST as cronPublish } from "@/app/api/cron/publish/route";
import { AUDIT_ACTIONS, SYSTEM_ACTOR_NAME } from "@/lib/audit";
import { loadRoundResult, parseRoundSnapshot } from "@/lib/round-snapshots";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  jsonRequest,
  prisma,
  request,
  routeParams,
  signIn,
} from "./helpers";

/** A course with a video, a reading and a quiz (two questions), and a learner's progress. */
async function richCourse() {
  const course = await createCourse({
    title: "Club Officer Essentials",
    slug: "club-officer-essentials",
    officerTraining: true,
    requireAttestation: true,
    enforceSequence: true,
    minWatchPercent: 85,
    targetRoles: ["Club President", "Club Secretary"],
    objectives: "Run a great club",
    lessons: [
      {
        title: "Welcome video",
        mediaType: "VIMEO",
        vimeoId: "123456",
        videoUrl: null,
        captionsUrl: "/uploads/welcome.vtt",
        transcript: "Welcome, officers.",
        durationSeconds: 300,
        resourceUrl: "/uploads/slides.pdf",
        resourceLabel: "Slides",
      },
      { title: "Your duties", type: "READING", body: "# Duties\nLead.", durationSeconds: 0 },
      {
        title: "Quick check",
        type: "QUIZ",
        body: "Two questions",
        passPercent: 50,
        maxAttempts: 2,
        durationSeconds: 0,
        questions: {
          create: [
            {
              prompt: "How often does the club meet?",
              explanation: "Most clubs meet weekly.",
              sortOrder: 0,
              options: {
                create: [
                  { text: "Never", correct: false, sortOrder: 0 },
                  { text: "Weekly", correct: true, sortOrder: 1 },
                ],
              },
            },
            {
              prompt: "Pick the officer roles",
              allowMultiple: true,
              sortOrder: 1,
              options: {
                create: [
                  { text: "President", correct: true, sortOrder: 0 },
                  { text: "Mascot", correct: false, sortOrder: 1 },
                ],
              },
            },
          ],
        },
      },
    ],
  });
  await prisma.module.update({
    where: { id: course.lessons[0].moduleId },
    data: { description: "Start here", resourceUrl: "/uploads/checklist.pdf" },
  });
  const learner = await createUser();
  await createCompletion(learner, course, new Date());
  return course;
}

async function loadDeep(courseId: string) {
  return prisma.course.findUniqueOrThrow({
    where: { id: courseId },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: {
          lessons: {
            orderBy: { sortOrder: "asc" },
            include: {
              questions: {
                orderBy: { sortOrder: "asc" },
                include: { options: { orderBy: { sortOrder: "asc" } } },
              },
            },
          },
        },
      },
      _count: { select: { courseProgress: true, completions: true } },
    },
  });
}

/** The content without ids, foreign keys and timestamps, to compare a copy with its source. */
function content(course: Awaited<ReturnType<typeof loadDeep>>) {
  return course.modules.map(({ id, courseId, createdAt, updatedAt, lessons, ...module }) => ({
    ...module,
    lessons: lessons.map(({ id, moduleId, createdAt, updatedAt, questions, ...lesson }) => ({
      ...lesson,
      questions: questions.map(({ id, lessonId, createdAt, updatedAt, options, ...question }) => ({
        ...question,
        options: options.map(({ id, questionId, ...option }) => option),
      })),
    })),
  }));
}

async function duplicateCourse(courseId: string, body: Record<string, unknown> = {}) {
  const response = await duplicate(
    jsonRequest(`/api/admin/courses/${courseId}/duplicate`, body),
    routeParams({ id: courseId }),
  );
  return { status: response.status, body: await response.json() };
}

describe("duplicating a course", () => {
  test("copies settings, modules, lessons and quizzes, without progress, and audits it", async () => {
    const admin = await createAdmin();
    signIn(admin);
    const source = await richCourse();

    const { status, body } = await duplicateCourse(source.id);
    expect(status).toBe(201);
    expect(body.title).toBe("Club Officer Essentials (copy)");
    expect(body.slug).toBe("club-officer-essentials-copy");

    const original = await loadDeep(source.id);
    const copy = await loadDeep(body.id);
    expect(copy).toMatchObject({
      published: false,
      copiedFromId: source.id,
      officerTraining: true,
      requireAttestation: true,
      enforceSequence: true,
      minWatchPercent: 85,
      targetRoles: ["Club President", "Club Secretary"],
      objectives: "Run a great club",
      publishAt: null,
    });
    expect(content(copy)).toEqual(content(original));
    expect(copy.modules[0].lessons[2].questions[0].explanation).toBe("Most clubs meet weekly.");
    expect(copy._count).toEqual({ courseProgress: 0, completions: 0 });
    expect(original._count).toEqual({ courseProgress: 1, completions: 1 });

    const ids = (course: typeof copy) =>
      course.modules.flatMap((module) => [
        module.id,
        ...module.lessons.flatMap((lesson) => [
          lesson.id,
          ...lesson.questions.flatMap((question) => [
            question.id,
            ...question.options.map((option) => option.id),
          ]),
        ]),
      ]);
    expect(ids(copy).some((id) => ids(original).includes(id))).toBe(false);

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.courseDuplicate },
    });
    expect(audit).toMatchObject({ actorId: admin.id, courseId: body.id });
    expect(audit.summary).toContain("3 lessons, 2 quiz questions");
  });

  test("editing the copy leaves the original as it was", async () => {
    signIn(await createAdmin());
    const source = await richCourse();
    const { body } = await duplicateCourse(source.id, { title: "Essentials 2027" });
    expect(body.title).toBe("Essentials 2027");

    const copy = await loadDeep(body.id);
    const quiz = copy.modules[0].lessons[2];
    await prisma.lesson.update({ where: { id: quiz.id }, data: { title: "Changed" } });
    await prisma.quizOption.update({
      where: { id: quiz.questions[0].options[0].id },
      data: { text: "Changed", correct: true },
    });
    await prisma.module.update({ where: { id: copy.modules[0].id }, data: { title: "Changed" } });

    const original = await loadDeep(source.id);
    expect(original.modules[0].title).toBe("Module 1");
    expect(original.modules[0].lessons[2].title).toBe("Quick check");
    expect(original.modules[0].lessons[2].questions[0].options[0]).toMatchObject({
      text: "Never",
      correct: false,
    });
  });

  test("picks a free slug each time", async () => {
    signIn(await createAdmin());
    const source = await richCourse();
    const first = await duplicateCourse(source.id);
    const second = await duplicateCourse(source.id);
    expect(first.body.slug).toBe("club-officer-essentials-copy");
    expect(second.body.slug).toBe("club-officer-essentials-copy-2");
  });

  test("refuses a blank title and an unknown course", async () => {
    signIn(await createAdmin());
    const source = await richCourse();
    expect((await duplicateCourse(source.id, { title: "  " })).status).toBe(400);
    expect((await duplicateCourse("missing")).status).toBe(404);
  });
});

describe("copying a module from another course", () => {
  test("adds the module with its lessons and quizzes at the end, audited", async () => {
    const admin = await createAdmin();
    signIn(admin);
    const source = await richCourse();
    const target = await createCourse({ title: "Secretary track" });
    const moduleId = source.lessons[0].moduleId;

    const response = await copyModule(
      jsonRequest(`/api/admin/courses/${target.id}/modules/copy`, { moduleId }),
      routeParams({ id: target.id }),
    );
    expect(response.status).toBe(201);
    const created = await response.json();
    expect(created.sortOrder).toBe(1);
    expect(created.lessons).toHaveLength(3);
    expect(created.lessons[2].questions[1].options).toHaveLength(2);

    const after = await loadDeep(target.id);
    expect(after.modules).toHaveLength(2);
    expect(content(after)[1]).toEqual({ ...content(await loadDeep(source.id))[0], sortOrder: 1 });

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.moduleCopy },
    });
    expect(audit.courseId).toBe(target.id);
    expect(audit.summary).toContain('from "Club Officer Essentials" into "Secretary track"');
  });

  test("404 for a module that doesn't exist", async () => {
    signIn(await createAdmin());
    const target = await createCourse();
    const response = await copyModule(
      jsonRequest(`/api/admin/courses/${target.id}/modules/copy`, { moduleId: "missing" }),
      routeParams({ id: target.id }),
    );
    expect(response.status).toBe(404);
  });
});

describe("scheduled publishing", () => {
  const previousSecret = process.env.CRON_SECRET;
  beforeEach(() => {
    process.env.CRON_SECRET = "test-cron-secret";
  });
  afterEach(() => {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  });

  function cron(secret?: string) {
    return cronPublish(
      request("/api/cron/publish", {
        method: "POST",
        headers: secret ? { authorization: `Bearer ${secret}` } : {},
      }),
    );
  }

  test("refuses calls without the secret", async () => {
    expect((await cron()).status).toBe(401);
    expect((await cron("wrong")).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await cron("test-cron-secret")).status).toBe(503);
  });

  test("publishes and unpublishes what is due, clears the dates and audits each", async () => {
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 86_400_000);
    const toPublish = await createCourse({
      title: "To publish",
      published: false,
      publishAt: past,
      unpublishAt: future,
    });
    const toUnpublish = await createCourse({ title: "To unpublish", unpublishAt: past });
    const empty = await createCourse({
      title: "Empty",
      published: false,
      publishAt: past,
      lessons: [],
    });
    const later = await createCourse({ title: "Later", published: false, publishAt: future });

    const response = await cron("test-cron-secret");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      published: 1,
      unpublished: 1,
      cleared: 0,
      blocked: [empty.id],
    });

    const read = (id: string) =>
      prisma.course.findUniqueOrThrow({
        where: { id },
        select: { published: true, publishAt: true, unpublishAt: true },
      });
    expect(await read(toPublish.id)).toEqual({
      published: true,
      publishAt: null,
      unpublishAt: future,
    });
    expect(await read(toUnpublish.id)).toEqual({
      published: false,
      publishAt: null,
      unpublishAt: null,
    });
    expect(await read(empty.id)).toEqual({ published: false, publishAt: past, unpublishAt: null });
    expect(await read(later.id)).toEqual({
      published: false,
      publishAt: future,
      unpublishAt: null,
    });

    const entries = await prisma.auditLog.findMany({ orderBy: { action: "asc" } });
    expect(
      entries.map((entry) => [entry.action, entry.courseId, entry.actorId, entry.actorName]),
    ).toEqual([
      [AUDIT_ACTIONS.courseScheduledPublish, toPublish.id, null, SYSTEM_ACTOR_NAME],
      [AUDIT_ACTIONS.courseScheduledUnpublish, toUnpublish.id, null, SYSTEM_ACTOR_NAME],
    ]);

    // A second run has nothing left to do.
    expect(await (await cron("test-cron-secret")).json()).toMatchObject({
      published: 0,
      unpublished: 0,
    });
    expect(await prisma.auditLog.count()).toBe(2);
  });

  test("the editor saves a schedule and refuses unpublish before publish", async () => {
    signIn(await createAdmin());
    const course = await createCourse({ published: false });
    const patch = (body: Record<string, unknown>) =>
      patchCourse(
        jsonRequest(`/api/admin/courses/${course.id}`, body, "PATCH"),
        routeParams({ id: course.id }),
      );

    const saved = await patch({ publishAt: "2030-12-01T07:00:00.000Z" });
    expect(saved.status).toBe(200);
    expect((await saved.json()).publishAt).toBe("2030-12-01T07:00:00.000Z");

    const refused = await patch({ unpublishAt: "2030-11-30T07:00:00.000Z" });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/after the publish date/);

    expect((await patch({ unpublishAt: "2031-02-28T21:59:00.000Z" })).status).toBe(200);
    expect((await patch({ publishAt: "not a date" })).status).toBe(400);
    const cleared = await patch({ publishAt: null });
    expect((await cleared.json()).publishAt).toBeNull();
  });
});

describe("round results", () => {
  async function setUp() {
    const admin = await createAdmin({ name: "Ann Admin" });
    const round = await prisma.trainingRound.create({
      data: { name: "Current round", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
    });
    const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
    for (const officerRole of [
      "Club President",
      "Club Secretary",
      "Club Treasurer",
      "Sergeant at Arms",
    ]) {
      const officer = await createUser({
        clubNumber: "1234",
        clubName: "Speakers Corner",
        district: "74",
        division: "A",
        area: "01",
        officerRole,
      });
      await createCompletion(officer, course, new Date());
    }
    await createUser({
      clubNumber: "5678",
      clubName: "Quiet Club",
      district: "74",
      division: "B",
      area: "02",
      officerRole: "Club President",
      name: "Wes Waiting",
    });
    return { admin, round };
  }

  test("saving freezes the result, audited; the summary and CSV use it", async () => {
    const { admin, round } = await setUp();
    signIn(admin);

    const live = await loadRoundResult(round);
    expect(live.source).toBe("live");
    expect(live.data.summary).toMatchObject({ clubs: 2, clubsMeetingGoal: 1 });

    const response = await saveSnapshot(
      request(`/api/admin/rounds/${round.id}/snapshots`, { method: "POST" }),
      routeParams({ id: round.id }),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.summary).toMatchObject({ clubs: 2, clubsMeetingGoal: 1, clubsWithNoneTrained: 1 });
    expect(body.takenByName).toContain("Ann Admin");

    const stored = await prisma.roundSnapshot.findFirstOrThrow({ where: { roundId: round.id } });
    const data = parseRoundSnapshot(stored.data);
    expect(data?.rows.find((row) => row.clubNumber === "1234")).toMatchObject({
      trainedCount: 4,
      meetsGoal: true,
      division: "A",
    });
    expect(
      data?.rows
        .find((row) => row.clubNumber === "5678")
        ?.roles.find((role) => role.role === "Club President"),
    ).toMatchObject({ status: "registered", outstanding: ["Wes Waiting"] });

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.roundSnapshot },
    });
    expect(audit.actorId).toBe(admin.id);
    expect(audit.summary).toContain("1 of 2 clubs");

    // Later changes don't alter the saved result.
    await prisma.user.updateMany({ where: { clubNumber: "1234" }, data: { clubNumber: "9999" } });
    await prisma.courseCompletion.deleteMany({});
    const saved = await loadRoundResult(round);
    expect(saved.source).toBe("snapshot");
    expect(saved.data.summary.clubsMeetingGoal).toBe(1);

    const csv = await snapshotCsv(
      request(`/api/admin/rounds/${round.id}/snapshots`),
      routeParams({ id: round.id }),
    );
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toContain("text/csv");
    const text = await csv.text();
    expect(text).toContain('"Speakers Corner"');
    expect(text).toContain('"Wes Waiting"');
  });

  test("the latest of several snapshots is shown", async () => {
    const { admin, round } = await setUp();
    signIn(admin);
    const save = () =>
      saveSnapshot(
        request(`/api/admin/rounds/${round.id}/snapshots`, { method: "POST" }),
        routeParams({ id: round.id }),
      );
    expect((await save()).status).toBe(201);
    await createUser({
      clubNumber: "4321",
      clubName: "New Club",
      district: "74",
      division: "C",
      officerRole: "Club President",
    });
    expect((await save()).status).toBe(201);
    expect(await prisma.roundSnapshot.count()).toBe(2);
    const latest = await loadRoundResult(round);
    expect(latest.data.summary.clubs).toBe(3);
  });

  test("CSV is 404 before a result is saved, and unknown rounds are 404", async () => {
    const { admin, round } = await setUp();
    signIn(admin);
    const csv = await snapshotCsv(
      request(`/api/admin/rounds/${round.id}/snapshots`),
      routeParams({ id: round.id }),
    );
    expect(csv.status).toBe(404);
    const missing = await saveSnapshot(
      request("/api/admin/rounds/missing/snapshots", { method: "POST" }),
      routeParams({ id: "missing" }),
    );
    expect(missing.status).toBe(404);
  });
});

describe("access", () => {
  test("learners are refused every new admin route", async () => {
    const learner = await createUser();
    signIn(learner);
    const course = await createCourse();
    const round = await prisma.trainingRound.create({
      data: { name: "Round", startsOn: dayFromToday(-1), endsOn: dayFromToday(1) },
    });

    const responses = await Promise.all([
      duplicate(
        jsonRequest(`/api/admin/courses/${course.id}/duplicate`, {}),
        routeParams({ id: course.id }),
      ),
      copyModule(
        jsonRequest(`/api/admin/courses/${course.id}/modules/copy`, {
          moduleId: course.lessons[0].moduleId,
        }),
        routeParams({ id: course.id }),
      ),
      saveSnapshot(
        request(`/api/admin/rounds/${round.id}/snapshots`, { method: "POST" }),
        routeParams({ id: round.id }),
      ),
      snapshotCsv(
        request(`/api/admin/rounds/${round.id}/snapshots`),
        routeParams({ id: round.id }),
      ),
    ]);
    expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403]);
    expect(await prisma.course.count()).toBe(1);
    expect(await prisma.module.count()).toBe(1);
    expect(await prisma.roundSnapshot.count()).toBe(0);
  });
});
