/**
 * Copying course content: "Duplicate for next year" (a whole course) and "Copy a module from
 * another course" into the one being edited.
 *
 * Copies are independent: new rows for every module, lesson, quiz question and option, so editing
 * the copy never changes the original. Learners' progress, completions and quiz attempts are never
 * copied. Uploaded files (videos, captions, downloads) are shared by URL, which is safe: an upload
 * can't be deleted while any lesson or module still links to it (src/lib/uploads.ts).
 *
 * Why modules are copied rather than shared live between role courses: progress, quiz attempts
 * and completion are recorded per lesson, and a course's completion rules (watch requirement,
 * sequence, attestation) are the course's own. One lesson in two courses would make watching it
 * for one course count for the other, and an edit made for one course's learners would silently
 * change another's requirements.
 *
 * The planning functions are pure (course-copy.test.ts); the two writers at the end take the
 * transaction they run in.
 */

import type { Prisma } from "@prisma/client";

import { slugify } from "@/lib/slugify";

// --- What is read from the source ----------------------------------------------------------

export type SourceOption = Prisma.QuizOptionGetPayload<object>;
export type SourceQuestion = Prisma.QuizQuestionGetPayload<object> & { options: SourceOption[] };
export type SourceLesson = Prisma.LessonGetPayload<object> & { questions: SourceQuestion[] };
export type SourceModule = Prisma.ModuleGetPayload<object> & { lessons: SourceLesson[] };
export type SourceCourse = Prisma.CourseGetPayload<object> & { modules: SourceModule[] };

/** The include that loads everything a copy needs, in order. */
export const COPY_INCLUDE = {
  lessons: {
    orderBy: { sortOrder: "asc" },
    include: {
      questions: {
        orderBy: { sortOrder: "asc" },
        include: { options: { orderBy: { sortOrder: "asc" } } },
      },
    },
  },
} satisfies Prisma.ModuleInclude;

// --- Titles and slugs ----------------------------------------------------------------------

/** The suggested title of a duplicate: "Club Officer Essentials (copy)". */
export function copyTitle(title: string): string {
  return `${title.trim()} (copy)`;
}

/**
 * A slug for `title` that isn't in `taken`: the title's slug, else with -2, -3, … added.
 * Falls back to "course" when the title has no letters or digits.
 */
export function uniqueSlug(title: string, taken: Iterable<string>): string {
  const base = slugify(title) || "course";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

// --- Planning the rows ----------------------------------------------------------------------

function planQuestion(question: SourceQuestion): Prisma.QuizQuestionCreateWithoutLessonInput {
  const { id, lessonId, createdAt, updatedAt, options, ...fields } = question;
  return {
    ...fields,
    options: {
      create: options.map(({ id: _id, questionId: _questionId, ...option }) => option),
    },
  };
}

function planLesson(lesson: SourceLesson): Prisma.LessonCreateWithoutModuleInput {
  const { id, moduleId, createdAt, updatedAt, questions, ...fields } = lesson;
  return { ...fields, questions: { create: questions.map(planQuestion) } };
}

/**
 * The nested create for a copy of a module, at `sortOrder`: every lesson (all types, with video
 * ids and URLs, captions, transcripts, bodies and links) and every quiz question with its options
 * and explanation. Unknown future columns are copied too, since only ids, foreign keys and
 * timestamps are left out.
 */
export function planModuleCopy(
  source: SourceModule,
  sortOrder: number,
): Prisma.ModuleCreateWithoutCourseInput {
  const { id, courseId, createdAt, updatedAt, lessons, ...fields } = source;
  return { ...fields, sortOrder, lessons: { create: lessons.map(planLesson) } };
}

/**
 * The nested create for a duplicate of a course: every setting (target roles, officer training,
 * attestation, sequence, watch rules), every module in order, `copiedFromId` pointing back. The
 * duplicate starts unpublished, without a schedule (next year's dates are different).
 */
export function planCourseCopy(
  source: SourceCourse,
  target: { title: string; slug: string },
): Prisma.CourseCreateInput {
  const {
    id,
    createdAt,
    updatedAt,
    modules,
    title: _title,
    slug: _slug,
    published: _published,
    publishAt: _publishAt,
    unpublishAt: _unpublishAt,
    copiedFromId: _copiedFromId,
    // A duplicate hasn't been announced (backlog 9.6).
    announcedAt: _announcedAt,
    announcedByName: _announcedByName,
    ...settings
  } = source;
  return {
    ...settings,
    targetRoles: [...settings.targetRoles],
    title: target.title,
    slug: target.slug,
    published: false,
    publishAt: null,
    unpublishAt: null,
    copiedFromId: source.id,
    modules: {
      create: [...modules]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((module, index) => planModuleCopy(module, index)),
    },
  };
}

/** How much a copy holds, for the audit entry. */
export function countContent(modules: SourceModule[]) {
  const lessons = modules.flatMap((module) => module.lessons);
  return {
    modules: modules.length,
    lessons: lessons.length,
    questions: lessons.reduce((sum, lesson) => sum + lesson.questions.length, 0),
  };
}

function plural(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? "" : "s"}`;
}

function contentLabel(counts: ReturnType<typeof countContent>, withModules = true): string {
  const parts = [
    ...(withModules ? [plural(counts.modules, "module")] : []),
    plural(counts.lessons, "lesson"),
    plural(counts.questions, "quiz question"),
  ];
  return parts.join(", ");
}

export function courseDuplicateSummary(input: {
  sourceTitle: string;
  title: string;
  slug: string;
  counts: ReturnType<typeof countContent>;
}): string {
  return `Duplicated "${input.sourceTitle}" as "${input.title}" (/courses/${input.slug}, unpublished; ${contentLabel(input.counts)}).`;
}

export function moduleCopySummary(input: {
  moduleTitle: string;
  sourceCourseTitle: string;
  targetCourseTitle: string;
  counts: ReturnType<typeof countContent>;
}): string {
  return `Copied module "${input.moduleTitle}" from "${input.sourceCourseTitle}" into "${input.targetCourseTitle}" (${contentLabel(input.counts, false)}).`;
}

// --- Writing (in the caller's transaction) ---------------------------------------------------

type Tx = Prisma.TransactionClient;

/** Loads a course with everything a duplicate copies, or null. */
export async function loadCourseForCopy(tx: Tx, courseId: string): Promise<SourceCourse | null> {
  return tx.course.findUnique({
    where: { id: courseId },
    include: { modules: { orderBy: { sortOrder: "asc" }, include: COPY_INCLUDE } },
  });
}

/** The slugs already used that start like `title`'s, to pick a free one. */
export async function takenSlugs(tx: Tx, title: string): Promise<string[]> {
  const base = slugify(title) || "course";
  const rows = await tx.course.findMany({
    where: { slug: { startsWith: base } },
    select: { slug: true },
  });
  return rows.map((row) => row.slug);
}

/** Creates the duplicate. Returns it with the counts for the audit entry. */
export async function duplicateCourse(tx: Tx, source: SourceCourse, title: string) {
  const slug = uniqueSlug(title, await takenSlugs(tx, title));
  const course = await tx.course.create({
    data: planCourseCopy(source, { title, slug }),
    select: { id: true, title: true, slug: true },
  });
  return { course, counts: countContent(source.modules) };
}

/** Copies a module (with its lessons and quizzes) to the end of a course. Returns the new module. */
export async function copyModuleInto(tx: Tx, source: SourceModule, courseId: string) {
  const last = await tx.module.aggregate({ where: { courseId }, _max: { sortOrder: true } });
  const sortOrder = (last._max.sortOrder ?? -1) + 1;
  return tx.module.create({
    data: { ...planModuleCopy(source, sortOrder), course: { connect: { id: courseId } } },
    include: COPY_INCLUDE,
  });
}
