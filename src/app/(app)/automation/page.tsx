import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/shell/page-header";
import { AutomationList, type RuleRow } from "@/components/automation/automation-list";
import { Trigger, triggerInfo } from "@/lib/automation/types";

export const metadata = { title: "Automation" };

export default async function AutomationPage() {
  const user = await requireUser();
  const rules = await db.automationRule.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  const rows: RuleRow[] = rules.map((r) => {
    const t = Trigger.safeParse(r.trigger);
    return {
      id: r.id,
      name: r.name,
      enabled: r.enabled,
      trigger: t.success ? triggerInfo[t.data.type].label : "Invalid trigger",
      steps: Array.isArray(r.steps) ? r.steps.length : 0,
      lastRunAt: r.lastRunAt?.toISOString() ?? null,
      lastStatus: r.lastStatus,
      runCount: r.runCount,
      nextRunAt: r.enabled ? (r.nextRunAt?.toISOString() ?? null) : null,
    };
  });
  return (
    <>
      <PageHeader title="Automation" description="When something happens, Syncly does the steps for you: tasks, calendar, pages, notifications, email, AI and calls to other apps." />
      <AutomationList rules={rows} />
    </>
  );
}
