-- CreateTable
CREATE TABLE "LeaderReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sentById" TEXT,
    "sentByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaderReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeaderReminder_userId_createdAt_idx" ON "LeaderReminder"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "LeaderReminder" ADD CONSTRAINT "LeaderReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaderReminder" ADD CONSTRAINT "LeaderReminder_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
