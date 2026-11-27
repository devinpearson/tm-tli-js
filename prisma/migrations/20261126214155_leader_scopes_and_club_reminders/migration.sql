-- CreateEnum
CREATE TYPE "LeaderLevel" AS ENUM ('DISTRICT', 'DIVISION', 'AREA');

-- CreateTable
CREATE TABLE "LeaderScope" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "level" "LeaderLevel" NOT NULL,
    "district" TEXT NOT NULL,
    "division" TEXT,
    "area" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "LeaderScope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClubReminder" (
    "id" TEXT NOT NULL,
    "clubNumber" TEXT NOT NULL,
    "roundId" TEXT,
    "sentById" TEXT,
    "sentByName" TEXT NOT NULL,
    "recipients" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClubReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeaderScope_userId_idx" ON "LeaderScope"("userId");

-- CreateIndex
CREATE INDEX "LeaderScope_district_division_area_idx" ON "LeaderScope"("district", "division", "area");

-- CreateIndex
CREATE INDEX "ClubReminder_clubNumber_createdAt_idx" ON "ClubReminder"("clubNumber", "createdAt");

-- AddForeignKey
ALTER TABLE "LeaderScope" ADD CONSTRAINT "LeaderScope_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubReminder" ADD CONSTRAINT "ClubReminder_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
