import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AppShell } from "@/components/shell/app-shell";
import { pageTree } from "@/lib/knowledge/tree";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [notifications, pages] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    pageTree(user.id),
  ]);
  return (
    <AppShell
      user={{ name: user.name, email: user.email }}
      pages={pages}
      notifications={notifications.map((n) => ({ ...n, createdAt: n.createdAt.toISOString(), readAt: n.readAt?.toISOString() ?? null }))}
    >
      {children}
    </AppShell>
  );
}
