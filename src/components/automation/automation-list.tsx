"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, Loader2, Play, Plus, Sparkles, Workflow, XCircle } from "lucide-react";
import { createFromTemplate, runRuleNow, setRuleEnabled } from "@/lib/automation/actions";
import { TEMPLATES } from "@/lib/automation/types";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";

export type RuleRow = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: string;
  steps: number;
  lastRunAt: string | null;
  lastStatus: string | null;
  runCount: number;
  nextRunAt: string | null;
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function Switch({ on, onChange, label, busy }: { on: boolean; onChange: (v: boolean) => void; label: string; busy?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!on)}
      className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-60", on ? "bg-primary" : "bg-border-strong")}
    >
      <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} />
    </button>
  );
}

export function AutomationList({ rules }: { rules: RuleRow[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  const act = (key: string, fn: () => Promise<{ ok: boolean; error?: string | null } & Record<string, unknown>>, onOk?: (r: Record<string, unknown>) => void) => {
    setBusy(key);
    setError(null);
    setMessage(null);
    start(async () => {
      const r = await fn();
      setBusy(null);
      if (!r.ok) setError(r.error ?? "Something went wrong");
      else onOk?.(r);
      router.refresh();
    });
  };

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">Your automations</h2>
          <Link href="/automation/new" className={buttonClass("primary", "sm")}><Plus className="h-4 w-4" /> New automation</Link>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        {message && <Alert tone="success">{message}</Alert>}
        {rules.length === 0 ? (
          <Card>
            <EmptyState icon={Workflow} title="No automations yet" description="Start from a template below, or build your own: pick what starts it, then add the steps." />
          </Card>
        ) : (
          <Card className="divide-y divide-border p-0">
            {rules.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Switch on={r.enabled} label={`${r.enabled ? "Turn off" : "Turn on"} ${r.name}`} busy={busy === `e${r.id}`} onChange={(v) => act(`e${r.id}`, () => setRuleEnabled(r.id, v))} />
                <Link href={`/automation/${r.id}`} className="min-w-0 flex-1">
                  <p className={cn("truncate font-medium", r.enabled ? "text-ink" : "text-ink-3")}>{r.name}</p>
                  <p className="truncate text-xs text-ink-3">{r.trigger} → {r.steps} step{r.steps === 1 ? "" : "s"}</p>
                </Link>
                <div className="flex items-center gap-3 text-xs text-ink-3">
                  {r.nextRunAt && <span className="hidden items-center gap-1 sm:flex"><Clock className="h-3.5 w-3.5" /> Next {when(r.nextRunAt)}</span>}
                  {r.lastRunAt ? (
                    <span className="flex items-center gap-1">
                      {r.lastStatus === "SUCCESS" ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <XCircle className="h-3.5 w-3.5 text-danger" />}
                      {when(r.lastRunAt)} · {r.runCount} run{r.runCount === 1 ? "" : "s"}
                    </span>
                  ) : (
                    <span>Never run</span>
                  )}
                  <button
                    type="button"
                    onClick={() => act(`r${r.id}`, () => runRuleNow(r.id), (x) => setMessage(x.status === "SUCCESS" ? `“${r.name}” ran successfully.` : `“${r.name}” failed: ${x.error}`))}
                    className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-ink-2 hover:bg-surface-2 hover:text-ink"
                    title="Run it now with test data"
                  >
                    {busy === `r${r.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run
                  </button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Sparkles className="h-4 w-4 text-accent" /> Start from a template</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TEMPLATES.map((t, i) => (
            <button
              key={t.name}
              type="button"
              disabled={!!busy}
              onClick={() => act(`t${i}`, () => createFromTemplate(i), (x) => router.push(`/automation/${x.id}`))}
              className="rounded-lg border border-border bg-surface p-4 text-left transition-colors hover:border-border-strong hover:bg-surface-2/50 disabled:opacity-60"
            >
              <p className="flex items-center gap-2 font-medium text-ink">{busy === `t${i}` && <Loader2 className="h-4 w-4 animate-spin" />}{t.name}</p>
              <p className="mt-1 text-sm text-ink-2">{t.description}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
