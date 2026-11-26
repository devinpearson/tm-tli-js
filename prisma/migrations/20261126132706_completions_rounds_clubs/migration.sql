-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "officerTraining" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PendingRegistration" ADD COLUMN     "area" TEXT,
ADD COLUMN     "clubName" TEXT,
ADD COLUMN     "division" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "area" TEXT,
ADD COLUMN     "clubName" TEXT,
ADD COLUMN     "division" TEXT;

-- CreateTable
CREATE TABLE "CourseCompletion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT,
    "courseTitle" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "certificateCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "memberNumber" TEXT NOT NULL,
    "clubNumber" TEXT,
    "clubName" TEXT,
    "district" TEXT,
    "division" TEXT,
    "area" TEXT,
    "officerRole" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseCompletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingRound" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingRound_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CourseCompletion_certificateCode_key" ON "CourseCompletion"("certificateCode");

-- CreateIndex
CREATE INDEX "CourseCompletion_userId_idx" ON "CourseCompletion"("userId");

-- CreateIndex
CREATE INDEX "CourseCompletion_courseId_completedAt_idx" ON "CourseCompletion"("courseId", "completedAt");

-- CreateIndex
CREATE INDEX "CourseCompletion_completedAt_idx" ON "CourseCompletion"("completedAt");

-- CreateIndex
CREATE INDEX "TrainingRound_startsOn_idx" ON "TrainingRound"("startsOn");

-- AddForeignKey
ALTER TABLE "CourseCompletion" ADD CONSTRAINT "CourseCompletion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseCompletion" ADD CONSTRAINT "CourseCompletion_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: one completion record for every course already completed, with the learner's
-- current details (the best snapshot available) and a certificate code in the app's format
-- (TLI-XXXX-XXXX, see src/lib/completions.ts; md5 hex is a subset of its alphabet).
INSERT INTO "CourseCompletion" (
    "id", "userId", "courseId", "courseTitle", "completedAt", "certificateCode",
    "name", "memberNumber", "clubNumber", "district", "officerRole"
)
SELECT
    'bf_' || cp."id",
    cp."userId",
    cp."courseId",
    c."title",
    cp."completedAt",
    'TLI-' || upper(substr(md5(cp."id" || 'a'), 1, 4)) || '-' || upper(substr(md5(cp."id" || 'b'), 1, 4)),
    u."name",
    u."memberNumber",
    u."clubNumber",
    u."district",
    u."officerRole"
FROM "CourseProgress" cp
JOIN "User" u ON u."id" = cp."userId"
JOIN "Course" c ON c."id" = cp."courseId"
WHERE cp."completedAt" IS NOT NULL;
