import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { LessonMediaType, PrismaClient } from "@prisma/client";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const TEST_VIDEO_URL = "/videos/Big_Buck_Bunny_1080_10s_1MB.mp4";

async function main() {
  const course = await prisma.course.upsert({
    where: { slug: "club-officer-essentials" },
    update: {
      estimatedMinutes: 1,
    },
    create: {
      title: "Club Officer Essentials",
      slug: "club-officer-essentials",
      objectives:
        "Build a strong foundation for your club officer term with role clarity, meeting support, and member engagement.",
      estimatedMinutes: 1,
      published: true,
      minWatchPercent: 90,
      requireAttestation: true,
      modules: {
        create: [
          {
            title: "Welcome & Term Planning",
            description:
              "Start your term with clarity. Review your officer responsibilities and map out priorities for the year ahead.",
            resourceUrl: "/files/officer-checklist.txt",
            resourceLabel: "Download officer checklist",
            sortOrder: 0,
            lessons: {
              create: [
                {
                  title: "Your Officer Role Overview",
                  mediaType: LessonMediaType.LOCAL,
                  videoUrl: TEST_VIDEO_URL,
                  durationSeconds: 10,
                  sortOrder: 0,
                  required: true,
                },
                {
                  title: "Planning a Successful Term",
                  mediaType: LessonMediaType.LOCAL,
                  videoUrl: TEST_VIDEO_URL,
                  durationSeconds: 10,
                  sortOrder: 1,
                  required: true,
                },
              ],
            },
          },
          {
            title: "Club Operations",
            description:
              "Strengthen meeting quality and support fellow officers so your club stays welcoming and well run.",
            sortOrder: 1,
            lessons: {
              create: [
                {
                  title: "Supporting Quality Meetings",
                  mediaType: LessonMediaType.LOCAL,
                  videoUrl: TEST_VIDEO_URL,
                  durationSeconds: 10,
                  sortOrder: 0,
                  required: true,
                },
                {
                  title: "Optional: Mentoring New Officers",
                  mediaType: LessonMediaType.LOCAL,
                  videoUrl: TEST_VIDEO_URL,
                  durationSeconds: 10,
                  sortOrder: 1,
                  required: false,
                },
              ],
            },
          },
        ],
      },
    },
  });

  await prisma.lesson.updateMany({
    where: {
      module: {
        courseId: course.id,
      },
    },
    data: {
      mediaType: LessonMediaType.LOCAL,
      videoUrl: TEST_VIDEO_URL,
      vimeoId: null,
      durationSeconds: 10,
    },
  });

  await prisma.module.updateMany({
    where: { courseId: course.id, title: "Welcome & Term Planning" },
    data: {
      description:
        "Start your term with clarity. Review your officer responsibilities and map out priorities for the year ahead.",
      resourceUrl: "/files/officer-checklist.txt",
      resourceLabel: "Download officer checklist",
    },
  });

  await prisma.module.updateMany({
    where: { courseId: course.id, title: "Club Operations" },
    data: {
      description:
        "Strengthen meeting quality and support fellow officers so your club stays welcoming and well run.",
    },
  });

  console.log(`Seeded course: ${course.title} (${course.slug})`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
