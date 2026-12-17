import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai/providers";
import { PageHeader } from "@/components/shell/page-header";
import { WhatsAppView, type GroupItem, type InsightItem } from "@/components/whatsapp/whatsapp-view";

export const metadata = { title: "WhatsApp groups" };

export default async function WhatsAppPage({ searchParams }: { searchParams: Promise<{ group?: string; show?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const show = sp.show === "added" || sp.show === "dismissed" ? sp.show : "new";
  const groupId = sp.group ?? null;

  const [groups, counts, insights] = await Promise.all([
    db.whatsappGroup.findMany({
      where: { userId: user.id },
      orderBy: [{ watched: "desc" }, { name: "asc" }],
      include: { archives: { select: { id: true, messageCount: true, lastMessageAt: true, createdAt: true }, orderBy: { createdAt: "desc" } } },
    }),
    db.chatInsight.groupBy({ by: ["groupId"], where: { userId: user.id, status: "NEW" }, _count: true }),
    db.chatInsight.findMany({
      where: { userId: user.id, status: show.toUpperCase(), ...(groupId ? { groupId } : {}) },
      orderBy: [{ date: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      include: { group: { select: { name: true } } },
      take: 300,
    }),
  ]);
  const newBy = new Map(counts.map((c) => [c.groupId, c._count]));

  const groupItems: GroupItem[] = groups.map((g) => ({
    id: g.id,
    name: g.name,
    watched: g.watched,
    scanning: g.scanning && !!g.lastScanAt && Date.now() - g.lastScanAt.getTime() < 10 * 60_000,
    lastScanAt: g.lastScanAt?.toISOString() ?? null,
    lastScanNote: g.lastScanNote,
    processedUntil: g.processedUntil?.toISOString() ?? null,
    imports: g.archives.length,
    latestArchiveId: g.archives[0]?.id ?? null,
    lastMessageAt: g.archives.reduce<Date | null>((m, a) => (a.lastMessageAt && (!m || a.lastMessageAt > m) ? a.lastMessageAt : m), null)?.toISOString() ?? null,
    newCount: newBy.get(g.id) ?? 0,
  }));

  const items: InsightItem[] = insights.map((i) => ({
    id: i.id,
    groupId: i.groupId,
    group: i.group.name,
    kind: i.kind,
    title: i.title,
    detail: i.detail,
    date: i.date,
    time: i.time,
    url: i.url,
    sender: i.sender,
    evidence: i.evidence,
    messageAt: i.messageAt?.toISOString() ?? null,
    status: i.status,
    href: i.taskId ? `/tasks?task=${i.taskId}` : i.eventId && i.date ? `/scheduler?date=${i.date}&event=${i.eventId}` : i.noteId ? `/knowledge/${i.noteId}` : null,
  }));

  return (
    <>
      <PageHeader title="WhatsApp groups" description="Choose the groups that matter. AI reads their new messages and pulls out deadlines, exams, meetings, links, payments and announcements for you to keep." />
      <WhatsAppView groups={groupItems} items={items} groupId={groupId} show={show} aiReady={aiConfigured()} />
    </>
  );
}
