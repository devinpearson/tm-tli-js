-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "captionsUrl" TEXT,
ADD COLUMN     "transcript" TEXT;

-- AlterTable
ALTER TABLE "PendingRegistration" ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "termsVersion" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "termsVersion" TEXT;
