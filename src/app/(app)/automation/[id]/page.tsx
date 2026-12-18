import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { RuleInput, TEMPLATES, defaultStep, defaultTrigger } from "@/lib/automation/types";
import { RuleEditor, type RunRow } from "@/components/automation/rule-editor";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: id === "new" ? "New automation" : "Automation" };
}

export default async function AutomationRulePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ template?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (id === "new") {
    // A template opens here filled in, so it can be checked (and a URL added) before saving.
    const template = TEMPLATES[Number((await searchParams).template ?? -1)];
    return (
      <RuleEditor
        id={null}
        initial={template ? structuredClone(template.rule) : { name: "", enabled: true, trigger: defaultTrigger("whatsapp.insight"), steps: [defaultStep("create_task")] }}
        hookUrl={null}
        runs={[]}
        smtp={!!process.env.SMTP_HOST}
      />
    );
  }
  const rule = await db.automationRule.findFirst({ where: { id, userId: user.id }, include: { runs: { orderBy: { startedAt: "desc" }, take: 30 } } });
  if (!rule) notFound();
  const parsed = RuleInput.safeParse({ name: rule.name, enabled: rule.enabled, trigger: rule.trigger, steps: rule.steps });
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const runs: RunRow[] = rule.runs.map((r) => ({
    id: r.id,
    status: r.status,
    error: r.error,
    startedAt: r.startedAt.toISOString(),
    log: Array.isArray(r.log) ? (r.log as RunRow["log"]) : [],
    event: r.event ? JSON.stringify(r.event).slice(0, 2000) : null,
  }));
  return (
    <RuleEditor
      id={rule.id}
      initial={parsed.success ? parsed.data : { name: rule.name, enabled: rule.enabled, trigger: defaultTrigger("manual"), steps: [defaultStep("notify")] }}
      hookUrl={rule.hookToken ? `${base}/api/automation/hook/${rule.hookToken}` : null}
      runs={runs}
      smtp={!!process.env.SMTP_HOST}
    />
  );
}
