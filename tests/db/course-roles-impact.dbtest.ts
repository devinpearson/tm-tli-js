import { describe, expect, test } from "bun:test";

import { GET as getImpact } from "@/app/api/admin/courses/[id]/impact/route";
import { PATCH as patchCourse } from "@/app/api/admin/courses/[id]/route";
import { getLearnerCourseState } from "@/lib/courses";
import {
  getCourseAudienceCounts,
  getCourseBySlug,
  getLearnerCourses,
  getUserCourseProgress,
  getUserLessonProgress,
  mapLessonProgress,
} from "@/lib/queries";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  jsonRequest,
  prisma,
  request,
  routeParams,
  signIn,
  watchLessons,
} from "./helpers";

async function patch(courseId: string, body: unknown) {
  const response = await patchCourse(
    jsonRequest(`/api/admin/courses/${courseId}`, body, "PATCH"),
    routeParams({ id: courseId }),
  );
  return { status: response.status, body: await response.json() };
}

async function impact(courseId: string) {
  const response = await getImpact(
    request(`/api/admin/courses/${courseId}/impact`),
    routeParams({ id: courseId }),
  );
  return { status: response.status, body: await response.json() };
}

describe("course target roles (PATCH /api/admin/courses/[id])", () => {
  test("saves known roles once each, in OFFICER_ROLES order, and an empty list for everyone", async () => {
    signIn(await createAdmin());
    const course = await createCourse();

    const saved = await patch(course.id, {
      targetRoles: ["Club Treasurer", "Club President", "Club Treasurer"],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.targetRoles).toEqual(["Club President", "Club Treasurer"]);

    const everyone = await patch(course.id, { targetRoles: [] });
    expect(everyone.body.targetRoles).toEqual([]);
  });

  test("refuses roles that aren't officer roles, and leaves the course as it was", async () => {
    signIn(await createAdmin());
    const course = await createCourse({ targetRoles: ["Area Director"] });

    const refused = await patch(course.id, { targetRoles: ["Area Director", "Treasurer"] });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("Choose target roles from the officer roles list.");
    expect((await patch(course.id, { targetRoles: "Area Director" })).status).toBe(400);

    const stored = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
    expect(stored.targetRoles).toEqual(["Area Director"]);
  });

  test("learners can't change them", async () => {
    signIn(await createUser());
    const course = await createCourse();
    expect((await patch(course.id, { targetRoles: [] })).status).toBe(403);
  });
});

describe("recommended courses", () => {
  test("courses for the learner's role come first; every published course is still listed", async () => {
    const learner = await createUser({ officerRole: "Club Treasurer" });
    const general = await createCourse({ title: "A general" });
    const treasurer = await createCourse({ title: "B treasurer", targetRoles: ["Club Treasurer"] });
    const director = await createCourse({ title: "C director", targetRoles: ["Area Director"] });
    await createCourse({ title: "D draft", targetRoles: ["Club Treasurer"], published: false });

    const result = await getLearnerCourses(learner.id);
    expect(result.officerRole).toBe("Club Treasurer");
    expect(result.recommended.map((item) => item.course.id)).toEqual([treasurer.id]);
    expect(result.others.map((item) => item.course.id)).toEqual([general.id, director.id]);
  });

  test("with no role set nothing is recommended", async () => {
    const learner = await createUser();
    await createCourse({ targetRoles: ["Club Treasurer"] });
    const result = await getLearnerCourses(learner.id);
    expect(result.officerRole).toBeNull();
    expect(result.recommended).toEqual([]);
    expect(result.others).toHaveLength(1);
  });
});

describe("completion against the targeted audience", () => {
  test("counts learners by their current role, with completions among them", async () => {
    const targeted = await createCourse({ targetRoles: ["Club Treasurer", "Area Director"] });
    const everyone = await createCourse();
    const treasurer1 = await createUser({ officerRole: "Club Treasurer" });
    const treasurer2 = await createUser({ officerRole: "Club Treasurer" });
    await createUser({ officerRole: "Area Director" });
    const president = await createUser({ officerRole: "Club President" });
    await createUser();

    await createCompletion(treasurer1, targeted, new Date());
    // Outside the target roles: not counted for the targeted course.
    await createCompletion(president, targeted, new Date());
    await createCompletion(treasurer2, everyone, new Date());
    await createCompletion(president, everyone, new Date());
    // Part-way through: not completed.
    await prisma.courseProgress.create({
      data: { userId: treasurer2.id, courseId: targeted.id, status: "IN_PROGRESS" },
    });

    const counts = await getCourseAudienceCounts([targeted, everyone]);
    expect(counts.get(targeted.id)).toEqual({ audience: 3, completed: 1 });
    expect(counts.get(everyone.id)).toEqual({ audience: 5, completed: 2 });
  });
});

describe("GET /api/admin/courses/[id]/impact", () => {
  test("counts who a change to the requirements affects", async () => {
    const admin = await createAdmin();
    const course = await createCourse({ targetRoles: ["Club Treasurer"] });
    const done = await createUser({ officerRole: "Club Treasurer" });
    const partWay = await createUser();
    const opened = await createUser();
    await createCompletion(done, course, new Date());
    await prisma.courseProgress.create({
      data: { userId: partWay.id, courseId: course.id, status: "IN_PROGRESS" },
    });
    // Opened the course page but watched nothing: not part-way through.
    await prisma.courseProgress.create({ data: { userId: opened.id, courseId: course.id } });

    signIn(admin);
    const result = await impact(course.id);
    expect(result).toEqual({
      status: 200,
      body: {
        completed: 1,
        inProgress: 1,
        targetRoles: ["Club Treasurer"],
        audience: { audience: 1, completed: 1 },
      },
    });
  });

  test("admins only, and 404 for a missing course", async () => {
    const course = await createCourse();
    signIn(await createUser());
    expect((await impact(course.id)).status).toBe(403);
    signIn(await createAdmin());
    expect((await impact("missing")).status).toBe(404);
  });
});

describe("completed stays completed when a course changes", () => {
  test("a required lesson added after completion leaves the dashboard and course page at Completed, 100%", async () => {
    const learner = await createUser();
    const course = await createCourse({ lessons: [{}, {}] });
    await watchLessons(learner.id, course.lessons);
    await createCompletion(learner, course, new Date(Date.now() - 60_000));

    const added = await prisma.lesson.create({
      data: {
        moduleId: course.lessons[0].moduleId,
        title: "New required lesson",
        mediaType: "LOCAL",
        videoUrl: "/videos/new.mp4",
        durationSeconds: 60,
        sortOrder: 2,
        required: true,
      },
    });
    // And the bar raised for good measure.
    await prisma.course.update({
      where: { id: course.id },
      data: { minWatchPercent: 100, requireAttestation: true },
    });

    // Dashboard and course list.
    const { others } = await getLearnerCourses(learner.id);
    expect(others).toHaveLength(1);
    expect(others[0].state).toMatchObject({ status: "COMPLETED", percent: 100, completed: true });
    expect(others[0].state.changedSinceCompletion.map((lesson) => lesson.id)).toEqual([added.id]);

    // Course page, read the way the page reads it.
    const found = await getCourseBySlug(course.slug);
    if (!found) throw new Error("course not found");
    const lessonIds = found.modules.flatMap((module) => module.lessons.map((lesson) => lesson.id));
    const lessonMap = mapLessonProgress(await getUserLessonProgress(learner.id, lessonIds));
    const progress = await getUserCourseProgress(learner.id, course.id);
    const state = getLearnerCourseState(found, progress, lessonMap);
    expect(state).toMatchObject({ status: "COMPLETED", percent: 100 });

    // The completion record (certificate) is untouched.
    expect(await prisma.courseCompletion.count({ where: { userId: learner.id } })).toBe(1);
  });

  test("a learner part-way through is measured against the new lesson", async () => {
    const learner = await createUser();
    const course = await createCourse({ lessons: [{}, {}] });
    await watchLessons(learner.id, [course.lessons[0]]);
    await prisma.courseProgress.create({
      data: { userId: learner.id, courseId: course.id, status: "IN_PROGRESS" },
    });
    await prisma.lesson.create({
      data: {
        moduleId: course.lessons[0].moduleId,
        title: "New required lesson",
        mediaType: "LOCAL",
        videoUrl: "/videos/new.mp4",
        durationSeconds: 60,
        sortOrder: 2,
      },
    });

    const { others } = await getLearnerCourses(learner.id);
    expect(others[0].state).toMatchObject({ status: "IN_PROGRESS", percent: 33, completed: false });
  });
});
