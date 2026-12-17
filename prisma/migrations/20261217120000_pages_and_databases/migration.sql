-- AlterTable
ALTER TABLE "notes" ADD COLUMN     "content" JSONB,
ADD COLUMN     "cover" TEXT,
ADD COLUMN     "dbSchema" JSONB,
ADD COLUMN     "icon" TEXT,
ADD COLUMN     "isDatabase" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "parentId" TEXT,
ADD COLUMN     "position" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "props" JSONB;

-- CreateIndex
CREATE INDEX "notes_userId_parentId_idx" ON "notes"("userId", "parentId");

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

