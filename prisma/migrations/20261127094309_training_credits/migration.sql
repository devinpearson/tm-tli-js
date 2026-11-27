-- CreateEnum
CREATE TYPE "TrainingCreditSource" AS ENUM ('MANUAL', 'ATTENDANCE_LIST');

-- CreateTable
CREATE TABLE "TrainingCredit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "source" "TrainingCreditSource" NOT NULL DEFAULT 'MANUAL',
    "trainedOn" DATE,
    "name" TEXT NOT NULL,
    "memberNumber" TEXT NOT NULL,
    "clubNumber" TEXT NOT NULL,
    "clubName" TEXT,
    "district" TEXT,
    "division" TEXT,
    "area" TEXT,
    "officerRole" TEXT NOT NULL,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingCredit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrainingCredit_roundId_clubNumber_idx" ON "TrainingCredit"("roundId", "clubNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingCredit_userId_roundId_key" ON "TrainingCredit"("userId", "roundId");

-- AddForeignKey
ALTER TABLE "TrainingCredit" ADD CONSTRAINT "TrainingCredit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingCredit" ADD CONSTRAINT "TrainingCredit_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "TrainingRound"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingCredit" ADD CONSTRAINT "TrainingCredit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
