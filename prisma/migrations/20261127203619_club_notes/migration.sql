-- CreateTable
CREATE TABLE "ClubNote" (
    "id" TEXT NOT NULL,
    "clubNumber" TEXT NOT NULL,
    "roundId" TEXT,
    "body" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClubNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClubNote_clubNumber_createdAt_idx" ON "ClubNote"("clubNumber", "createdAt");

-- AddForeignKey
ALTER TABLE "ClubNote" ADD CONSTRAINT "ClubNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
