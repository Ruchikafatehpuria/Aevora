"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, CheckCircle2, Copy, KeyRound, Loader2, Play, Plus, Save, Trash2, XCircle, Zap } from "lucide-react";
import { deleteRule, listTargets, regenerateHookToken, runRuleNow, saveRule } from "@/lib/automation/actions";
import {
  defaultStep, defaultTrigger, stepInfo, triggerInfo,
  type RuleInput, type Step, type StepType, type Trigger, type TriggerType,
} from "@/lib/automation/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "./automation-list";

export type RunRow = { id: string; status: string; error: string | null; startedAt: string; log: { step: string; ok: boolean; message: string }[]; event: string | null };
type Target = { id: string; title: string; isDatabase: boolean; props: { id: string; name: string; options: { id: string; name: string }[] }[] };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const KINDS = [
  ["task", "Deadlines"], ["event", "Events"], ["info", "Announcements"], ["link", "Links"], ["money", "Money"], ["contact", "Contacts"],
] as const;

export function RuleEditor({ id, initial, hookUrl, runs, smtp }: { id: string | null; initial: RuleInput; hookUrl: string | null; runs: RunRow[]; smtp: boolean }) {
  const router = useRouter();
  const [rule, setRule] = useState<RuleInput>(initial);
  const [targets, setTargets] = useState<Target[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [, start] = useTransition();

  useEffect(() => {
    void listTargets().then((r) => r.ok && setTargets(r.pages));
  }, []);

  const update = (patch: Partial<RuleInput>) => {
    setRule((r) => ({ ...r, ...patch }));
    setDirty(true);
  };
  const setTrigger = (t: Trigger) => update({ trigger: t });
  const setStep = (i: number, s: Step) => update({ steps: rule.steps.map((x, j) => (j === i ? s : x)) });

  const save = (thenRun = false) => {
    setBusy(thenRun ? "run" : "save");
    setError(null);
    setMessage(null);
    start(async () => {
      const res = await saveRule(id, { ...rule, name: rule.name.trim() || triggerInfo[rule.trigger.type].label });
      if (!res.ok) {
        setBusy(null);
        return setError(res.error);
      }
      setDirty(false);
      if (thenRun) {
        const r = await runRuleNow(res.id);
        if (!r.ok) setError(r.error);
        else if (r.status === "SUCCESS") setMessage("Test run finished. See the result under Run history.");
        else setError(`Test run failed: ${r.error}`);
      } else setMessage("Saved.");
      setBusy(null);
      if (!id) router.replace(`/automation/${res.id}`);
      else router.refresh();
    });
  };

  // Field names the steps can use: the trigger's, then outputs of earlier steps.
  const fieldsFor = (i: number) => [...new Set([...triggerInfo[rule.trigger.type].fields, ...rule.steps.slice(0, i).flatMap((s) => stepInfo[s.type].outputs), "today", "now"])];
  const databases = targets.filter((t) => t.isDatabase);

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-16">
      <div className="flex items-center gap-2">
        <Link href="/automation" className="rounded-md p-1.5 text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label="Back to automations"><ArrowLeft className="h-4 w-4" /></Link>
        <input
          value={rule.name}
          onChange={(e) => update({ name: e.target.value })}
          placeholder="Name this automation"
          aria-label="Automation name"
          maxLength={120}
          className="min-w-0 flex-1 bg-transparent font-display text-2xl font-bold tracking-tight text-ink placeholder:text-border-strong focus:outline-none"
        />
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <Switch on={rule.enabled} label="On" onChange={(v) => update({ enabled: v })} /> {rule.enabled ? "On" : "Off"}
        </label>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {message && <Alert tone="success">{message}</Alert>}

      {/* Trigger */}
      <Card className="p-4">
        <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-3"><Zap className="h-3.5 w-3.5 text-accent" /> When</p>
        <Select
          value={rule.trigger.type}
          onChange={(e) => setTrigger(defaultTrigger(e.target.value as TriggerType))}
          aria-label="Trigger"
        >
          {(Object.keys(triggerInfo) as TriggerType[]).map((t) => <option key={t} value={t}>{triggerInfo[t].label}</option>)}
        </Select>
        <p className="mt-2 text-sm text-ink-2">{triggerInfo[rule.trigger.type].hint}</p>

        <div className="mt-3 space-y-3">
          {rule.trigger.type === "schedule" && (() => {
            const t = rule.trigger;
            return (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Repeat" htmlFor="t-every">
                  <Select id="t-every" value={t.every} onChange={(e) => setTrigger({ ...t, every: e.target.value as typeof t.every })}>
                    <option value="day">Every day</option>
                    <option value="weekday">Every weekday (Mon–Fri)</option>
                    <option value="week">Every week</option>
                    <option value="hour">Every hour</option>
                  </Select>
                </Field>
                {t.every === "week" && (
                  <Field label="On" htmlFor="t-day">
                    <Select id="t-day" value={t.day} onChange={(e) => setTrigger({ ...t, day: Number(e.target.value) })}>
                      {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                    </Select>
                  </Field>
                )}
                <Field label={t.every === "hour" ? "At minute" : "At"} htmlFor="t-time">
                  <Input id="t-time" type="time" value={t.time} onChange={(e) => setTrigger({ ...t, time: e.target.value || "08:00" })} />
                </Field>
              </div>
            );
          })()}

          {rule.trigger.type === "whatsapp.insight" && (() => {
            const t = rule.trigger;
            return (
              <>
                <Field label="Group name contains" htmlFor="t-group" hint="Leave empty for every watched group.">
                  <Input id="t-group" value={t.group} onChange={(e) => setTrigger({ ...t, group: e.target.value })} placeholder="e.g. CSE 3rd year" />
                </Field>
                <div>
                  <p className="mb-1.5 text-sm font-medium text-ink">Only these kinds <span className="font-normal text-ink-3">(none ticked = all)</span></p>
                  <div className="flex flex-wrap gap-1.5">
                    {KINDS.map(([k, label]) => {
                      const on = t.kinds.includes(k);
                      return (
                        <button key={k} type="button" aria-pressed={on} onClick={() => setTrigger({ ...t, kinds: on ? t.kinds.filter((x) => x !== k) : [...t.kinds, k] })} className={cn("rounded-md border px-2.5 py-1 text-sm", on ? "border-primary bg-primary-soft text-primary" : "border-border text-ink-2 hover:bg-surface-2")}>
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            );
          })()}

          {rule.trigger.type === "file.added" && (() => {
            const t = rule.trigger;
            return (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="File name contains" htmlFor="t-name" hint="Optional">
                  <Input id="t-name" value={t.nameContains} onChange={(e) => setTrigger({ ...t, nameContains: e.target.value })} placeholder="e.g. invoice" />
                </Field>
                <Field label="Came from" htmlFor="t-src">
                  <Select id="t-src" value={t.source} onChange={(e) => setTrigger({ ...t, source: e.target.value as typeof t.source })}>
                    <option value="any">Anywhere</option>
                    <option value="WHATSAPP">WhatsApp</option>
                    <option value="MANUAL_UPLOAD">Upload</option>
                    <option value="CAMERA_SCAN">Camera scan</option>
                    <option value="SHARE_SHEET">Shared from another app</option>
                  </Select>
                </Field>
              </div>
            );
          })()}

          {rule.trigger.type === "page.row_changed" && (() => {
            const t = rule.trigger;
            const db = databases.find((d) => d.id === t.databaseId);
            const prop = db?.props.find((p) => p.id === t.propId);
            return databases.length ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Database" htmlFor="t-db">
                  <Select id="t-db" value={t.databaseId} onChange={(e) => { const d = databases.find((x) => x.id === e.target.value); setTrigger({ ...t, databaseId: e.target.value, propId: d?.props[0]?.id ?? "", value: "" }); }}>
                    <option value="">Choose…</option>
                    {databases.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </Select>
                </Field>
                <Field label="Property" htmlFor="t-prop">
                  <Select id="t-prop" value={t.propId} onChange={(e) => setTrigger({ ...t, propId: e.target.value, value: "" })} disabled={!db}>
                    {!db?.props.length && <option value="">No Select or Status property</option>}
                    {db?.props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </Field>
                <Field label="Changes to" htmlFor="t-val">
                  <Select id="t-val" value={t.value} onChange={(e) => setTrigger({ ...t, value: e.target.value })} disabled={!prop}>
                    <option value="">Any value</option>
                    {prop?.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                </Field>
              </div>
            ) : (
              <Alert tone="info">Create a database in Knowledge first (type /database in a page).</Alert>
            );
          })()}

          {rule.trigger.type === "webhook" && (
            hookUrl ? (
              <div className="space-y-2">
                <p className="text-sm font-medium text-ink">Your secret webhook URL</p>
                <div className="flex gap-2">
                  <Input readOnly value={hookUrl} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
                  <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(hookUrl).then(() => setMessage("Copied."))}><Copy className="h-4 w-4" /> Copy</Button>
                </div>
                <p className="text-xs text-ink-3">
                  POST JSON to it, e.g. <code className="rounded bg-surface-2 px-1">{`{"title": "New form reply", "body": "…"}`}</code>, and use the fields as {"{{event.title}}"}. Anyone with the URL can run this automation, so keep it private.
                  {hookUrl.includes("localhost") && " It only works from this computer until Syncly is deployed online."}
                </p>
                <Button size="sm" variant="ghost" onClick={() => start(async () => { const r = await regenerateHookToken(id!); if (!r.ok) setError(r.error); else { setMessage("New URL created; the old one stopped working."); router.refresh(); } })}>
                  <KeyRound className="h-4 w-4" /> Make a new URL
                </Button>
              </div>
            ) : (
              <Alert tone="info">Save the automation to get its webhook URL.</Alert>
            )
          )}
        </div>
      </Card>

      {/* Steps */}
      <div className="space-y-3">
        {rule.steps.map((s, i) => (
          <StepCard
            key={i}
            index={i}
            step={s}
            fields={fieldsFor(i)}
            targets={targets}
            smtp={smtp}
            onChange={(n) => setStep(i, n)}
            onMove={(d) => {
              const next = [...rule.steps];
              const [x] = next.splice(i, 1);
              next.splice(i + d, 0, x!);
              update({ steps: next });
            }}
            onRemove={rule.steps.length > 1 ? () => update({ steps: rule.steps.filter((_, j) => j !== i) }) : undefined}
            last={i === rule.steps.length - 1}
          />
        ))}
        {rule.steps.length < 15 && (
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-ink-3" />
            <Select aria-label="Add a step" value="" onChange={(e) => e.target.value && update({ steps: [...rule.steps, defaultStep(e.target.value as StepType)] })} className="max-w-xs">
              <option value="">Add a step…</option>
              {(Object.keys(stepInfo) as StepType[]).map((t) => <option key={t} value={t}>{stepInfo[t].label}</option>)}
            </Select>
          </div>
        )}
      </div>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface/95 p-3 shadow-pop backdrop-blur">
        <Button onClick={() => save(false)} loading={busy === "save"} disabled={!!busy}><Save className="h-4 w-4" /> Save</Button>
        <Button variant="secondary" onClick={() => save(true)} loading={busy === "run"} disabled={!!busy}><Play className="h-4 w-4" /> Save &amp; test run</Button>
        {dirty && <span className="text-xs text-ink-3">Unsaved changes</span>}
        {id && (
          <Button
            variant={confirmDelete ? "danger" : "ghost"}
            className="ml-auto"
            onBlur={() => setConfirmDelete(false)}
            onClick={() => {
              if (!confirmDelete) return setConfirmDelete(true);
              start(async () => {
                await deleteRule(id);
                router.replace("/automation");
              });
            }}
          >
            <Trash2 className="h-4 w-4" /> {confirmDelete ? "Confirm delete" : "Delete"}
          </Button>
        )}
      </div>

      {id && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink">Run history</h2>
          {runs.length === 0 ? (
            <p className="text-sm text-ink-3">No runs yet. Use “Save &amp; test run” to try it with test data.</p>
          ) : (
            <Card className="divide-y divide-border p-0">
              {runs.map((r) => (
                <details key={r.id} className="group px-4 py-2.5">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-sm">
                    {r.status === "SUCCESS" ? <CheckCircle2 className="h-4 w-4 text-success" /> : r.status === "RUNNING" ? <Loader2 className="h-4 w-4 animate-spin text-ink-3" /> : <XCircle className="h-4 w-4 text-danger" />}
                    <span className="text-ink">{new Date(r.startedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit" })}</span>
                    <span className="truncate text-ink-3">{r.error ?? r.log.at(-1)?.message}</span>
                  </summary>
                  <ul className="mt-2 space-y-1 pl-6 text-xs">
                    {r.log.map((l, j) => (
                      <li key={j} className={l.ok ? "text-ink-2" : "text-danger"}>{l.ok ? "✓" : "✗"} {l.step}: {l.message}</li>
                    ))}
                    {r.event && <li className="break-all font-mono text-ink-3">Data: {r.event}</li>}
                  </ul>
                </details>
              ))}
            </Card>
          )}
        </section>
      )}
    </div>
  );
}

function StepCard({
  index, step, fields, targets, smtp, onChange, onMove, onRemove, last,
}: {
  index: number;
  step: Step;
  fields: string[];
  targets: Target[];
  smtp: boolean;
  onChange: (s: Step) => void;
  onMove: (delta: number) => void;
  onRemove?: () => void;
  last: boolean;
}) {
  const info = stepInfo[step.type];
  const tf = (label: string, key: string, opts: { area?: boolean; placeholder?: string; hint?: string } = {}) => {
    const value = (step as Record<string, unknown>)[key] as string;
    const set = (v: string) => onChange({ ...step, [key]: v } as Step);
    const fid = `s${index}-${key}`;
    return (
      <Field label={label} htmlFor={fid} hint={opts.hint}>
        {opts.area ? (
          <Textarea id={fid} value={value} onChange={(e) => set(e.target.value)} rows={3} placeholder={opts.placeholder} className="font-mono text-xs" />
        ) : (
          <Input id={fid} value={value} onChange={(e) => set(e.target.value)} placeholder={opts.placeholder} />
        )}
      </Field>
    );
  };

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-ink-2">{index + 1}</span>
        <p className="font-medium text-ink">{info.label}</p>
        <div className="ml-auto flex items-center gap-0.5">
          <button type="button" disabled={index === 0} onClick={() => onMove(-1)} className="rounded p-1 text-ink-3 hover:bg-surface-2 disabled:opacity-30" aria-label="Move step up"><ArrowUp className="h-4 w-4" /></button>
          <button type="button" disabled={last} onClick={() => onMove(1)} className="rounded p-1 text-ink-3 hover:bg-surface-2 disabled:opacity-30" aria-label="Move step down"><ArrowDown className="h-4 w-4" /></button>
          {onRemove && <button type="button" onClick={onRemove} className="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-danger" aria-label="Remove step"><Trash2 className="h-4 w-4" /></button>}
        </div>
      </div>
      <p className="mb-3 text-sm text-ink-2">{info.hint}</p>
      <div className="space-y-3">
        {step.type === "filter" && (
          <div className="grid gap-3 sm:grid-cols-3">
            {tf("Field", "field", { placeholder: "{{event.kind}}" })}
            <Field label="Condition" htmlFor={`s${index}-op`}>
              <Select id={`s${index}-op`} value={step.op} onChange={(e) => onChange({ ...step, op: e.target.value as typeof step.op })}>
                <option value="contains">contains</option>
                <option value="not_contains">doesn&apos;t contain</option>
                <option value="equals">equals</option>
                <option value="not_empty">is not empty</option>
                <option value="is_empty">is empty</option>
              </Select>
            </Field>
            {step.op !== "not_empty" && step.op !== "is_empty" && tf("Value", "value")}
          </div>
        )}
        {step.type === "create_task" && (
          <>
            {tf("Title", "title")}
            <div className="grid gap-3 sm:grid-cols-2">
              {tf("Due", "due", { placeholder: "{{event.date}} or +2", hint: "Empty = no date" })}
              <Field label="Priority" htmlFor={`s${index}-pr`}>
                <Select id={`s${index}-pr`} value={step.priority} onChange={(e) => onChange({ ...step, priority: e.target.value as typeof step.priority })}>
                  {["NONE", "LOW", "MEDIUM", "HIGH", "URGENT"].map((p) => <option key={p} value={p}>{p[0] + p.slice(1).toLowerCase()}</option>)}
                </Select>
              </Field>
            </div>
            {tf("Notes", "notes", { area: true })}
          </>
        )}
        {step.type === "create_event" && (
          <>
            {tf("Title", "title")}
            <div className="grid gap-3 sm:grid-cols-2">
              {tf("Date", "date", { placeholder: "{{event.date}} or +1" })}
              {tf("Time", "time", { placeholder: "{{event.time}} or 14:00", hint: "Empty = all day" })}
            </div>
            {tf("Notes", "notes", { area: true })}
          </>
        )}
        {step.type === "create_page" && (
          <>
            <Field label="Add to" htmlFor={`s${index}-parent`} hint="A database adds a row to it.">
              <Select id={`s${index}-parent`} value={step.parentId} onChange={(e) => onChange({ ...step, parentId: e.target.value })}>
                <option value="">Top level of Knowledge</option>
                {targets.map((t) => <option key={t.id} value={t.id}>{t.isDatabase ? "▦ " : ""}{t.title}</option>)}
              </Select>
            </Field>
            {tf("Title", "title")}
            {tf("Text", "body", { area: true, hint: "Markdown works: # heading, - list, - [ ] to-do" })}
          </>
        )}
        {step.type === "notify" && (
          <>
            {tf("Title", "title")}
            {tf("Message", "body", { area: true })}
            {tf("Opens", "link", { placeholder: "{{event.link}} or /tasks", hint: "A Syncly path (starts with /)" })}
          </>
        )}
        {step.type === "email_me" && (
          <>
            {!smtp && <Alert tone="info">Email isn&apos;t set up on this server yet (SMTP), so emails are printed to the server log instead of being sent.</Alert>}
            {tf("Subject", "subject")}
            {tf("Message", "body", { area: true })}
          </>
        )}
        {step.type === "ai" && tf("Instruction", "prompt", { area: true, placeholder: "Summarise this in one line: {{event.detail}}" })}
        {step.type === "http" && (
          <>
            <div className="grid gap-3 sm:grid-cols-[120px_minmax(0,1fr)]">
              <Field label="Method" htmlFor={`s${index}-m`}>
                <Select id={`s${index}-m`} value={step.method} onChange={(e) => onChange({ ...step, method: e.target.value as "GET" | "POST" })}>
                  <option>POST</option>
                  <option>GET</option>
                </Select>
              </Field>
              {tf("URL", "url", { placeholder: "https://hooks.slack.com/services/…" })}
            </div>
            {step.method === "POST" && tf("Body (JSON)", "body", { area: true, hint: 'Slack and Teams read "text"; Discord reads "content".' })}
          </>
        )}
      </div>
      {step.type !== "agenda" && step.type !== "filter" && (
        <p className="mt-3 text-xs text-ink-3">
          Fields you can use: {fields.map((f) => <code key={f} className="mr-1 rounded bg-surface-2 px-1 py-0.5">{`{{${f}}}`}</code>)}
        </p>
      )}
    </Card>
  );
}
