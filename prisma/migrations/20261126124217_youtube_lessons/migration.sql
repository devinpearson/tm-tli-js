-- AlterEnum
ALTER TYPE "LessonMediaType" ADD VALUE 'YOUTUBE';

-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "youtubeId" TEXT;
