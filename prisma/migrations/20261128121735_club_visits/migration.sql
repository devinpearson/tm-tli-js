-- CreateTable
CREATE TABLE "ClubVisit" (
    "id" TEXT NOT NULL,
    "clubNumber" TEXT NOT NULL,
    "visitedOn" DATE NOT NULL,
    "reportSent" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClubVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClubVisit_clubNumber_visitedOn_idx" ON "ClubVisit"("clubNumber", "visitedOn");

-- AddForeignKey
ALTER TABLE "ClubVisit" ADD CONSTRAINT "ClubVisit_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
