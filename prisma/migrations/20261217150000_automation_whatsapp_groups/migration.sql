-- AlterTable
ALTER TABLE "whatsapp_chat_archives" ADD COLUMN     "groupId" TEXT;

-- CreateTable
CREATE TABLE "whatsapp_groups" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "watched" BOOLEAN NOT NULL DEFAULT false,
    "processedUntil" TIMESTAMP(3),
    "lastScanAt" TIMESTAMP(3),
    "lastScanNote" TEXT,
    "scanning" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_insights" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "date" TEXT,
    "time" TEXT,
    "url" TEXT,
    "sender" TEXT,
    "evidence" TEXT,
    "messageAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "taskId" TEXT,
    "eventId" TEXT,
    "noteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_rules" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "trigger" JSONB NOT NULL,
    "steps" JSONB NOT NULL,
    "hookToken" TEXT,
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_runs" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "event" JSONB,
    "log" JSONB NOT NULL,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "automation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_groups_userId_name_key" ON "whatsapp_groups"("userId", "name");

-- CreateIndex
CREATE INDEX "chat_insights_userId_status_createdAt_idx" ON "chat_insights"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "chat_insights_groupId_idx" ON "chat_insights"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "automation_rules_hookToken_key" ON "automation_rules"("hookToken");

-- CreateIndex
CREATE INDEX "automation_rules_userId_idx" ON "automation_rules"("userId");

-- CreateIndex
CREATE INDEX "automation_rules_enabled_nextRunAt_idx" ON "automation_rules"("enabled", "nextRunAt");

-- CreateIndex
CREATE INDEX "automation_runs_ruleId_startedAt_idx" ON "automation_runs"("ruleId", "startedAt");

-- CreateIndex
CREATE INDEX "automation_runs_userId_startedAt_idx" ON "automation_runs"("userId", "startedAt");

-- AddForeignKey
ALTER TABLE "whatsapp_chat_archives" ADD CONSTRAINT "whatsapp_chat_archives_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "whatsapp_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_groups" ADD CONSTRAINT "whatsapp_groups_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_insights" ADD CONSTRAINT "chat_insights_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_insights" ADD CONSTRAINT "chat_insights_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "whatsapp_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_rules" ADD CONSTRAINT "automation_rules_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "automation_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: every chat already imported becomes a (not yet watched) group.
INSERT INTO "whatsapp_groups" ("id", "userId", "name", "createdAt")
SELECT 'wg_' || md5("userId" || "chatName"), "userId", "chatName", MIN("createdAt")
FROM "whatsapp_chat_archives" GROUP BY "userId", "chatName"
ON CONFLICT DO NOTHING;
UPDATE "whatsapp_chat_archives" a SET "groupId" = g.id FROM "whatsapp_groups" g WHERE g."userId" = a."userId" AND g.name = a."chatName";
