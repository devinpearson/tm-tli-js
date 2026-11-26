import type { CourseProgress, LessonProgress } from "@prisma/client";
import type { CourseWithContent } from "@/lib/courses";
import { prisma } from "@/lib/prisma";

export async function getPublishedCourses() {
  return prisma.course.findMany({
    where: { published: true },
    orderBy: { title: "asc" },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
}

export async function getCourseBySlug(slug: string) {
  return prisma.course.findUnique({
    where: { slug },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
}

export async function getUserCourseProgress(userId: string, courseId: string) {
  return prisma.courseProgress.findUnique({
    where: { userId_courseId: { userId, courseId } },
    include: { attestation: true },
  });
}

export async function getUserLessonProgress(userId: string, lessonIds: string[]) {
  if (lessonIds.length === 0) return [];
  return prisma.lessonProgress.findMany({
    where: { userId, lessonId: { in: lessonIds } },
  });
}

export async function getDashboardData(userId: string) {
  const courses = await getPublishedCourses();
  const courseIds = courses.map((course) => course.id);

  const courseProgressList = await prisma.courseProgress.findMany({
    where: { userId, courseId: { in: courseIds } },
    include: { attestation: true },
  });

  const allLessonIds = courses.flatMap((course) =>
    course.modules.flatMap((module) => module.lessons.map((lesson) => lesson.id)),
  );

  const lessonProgressList = await getUserLessonProgress(userId, allLessonIds);

  return {
    courses,
    courseProgressList,
    lessonProgressList,
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

export function mapProgress(progress: CourseProgress[]): Map<string, CourseProgress> {
  return new Map(progress.map((item) => [item.courseId, item]));
}

export function mapLessonProgress(progress: LessonProgress[]): Map<string, LessonProgress> {
  return new Map(progress.map((item) => [item.lessonId, item]));
}

export async function getLessonWithCourse(lessonId: string) {
  return prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      module: {
        include: {
          course: {
            include: {
              modules: {
                orderBy: { sortOrder: "asc" },
                include: { lessons: { orderBy: { sortOrder: "asc" } } },
              },
            },
          },
        },
      },
    },
  });
}

export async function getAllCoursesAdmin() {
  return prisma.course.findMany({
    orderBy: { updatedAt: "desc" },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
      _count: { select: { courseProgress: true } },
    },
  });
}

export async function getCourseAdmin(id: string) {
  return prisma.course.findUnique({
    where: { id },
    include: {
      modules: {
        orderBy: { sortOrder: "asc" },
        include: { lessons: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
}

export async function getReportData(filters: {
  courseId?: string;
  district?: string;
  clubNumber?: string;
  officerRole?: string;
  status?: string;
}) {
  const users = await prisma.user.findMany({
    where: {
      ...(filters.district ? { district: filters.district } : {}),
      ...(filters.clubNumber ? { clubNumber: filters.clubNumber } : {}),
      ...(filters.officerRole ? { officerRole: filters.officerRole } : {}),
    },
    orderBy: { name: "asc" },
    include: {
      courseProgress: {
        where: filters.courseId ? { courseId: filters.courseId } : undefined,
        include: { attestation: true, course: true },
      },
      lessonProgress: true,
    },
  });

  return users.filter((user) => {
    if (!filters.status || !filters.courseId) return true;
    const progress = user.courseProgress.find((item) => item.courseId === filters.courseId);
    const status = progress?.status ?? "NOT_STARTED";
    return status === filters.status;
  });
}

export type ReportUser = Awaited<ReturnType<typeof getReportData>>[number];

export async function ensureCourseProgress(userId: string, course: CourseWithContent) {
  const existing = await getUserCourseProgress(userId, course.id);
  if (existing) return existing;

  return prisma.courseProgress.create({
    data: {
      userId,
      courseId: course.id,
    },
    include: { attestation: true },
  });
}
