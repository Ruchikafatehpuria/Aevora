import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { db } from "@/lib/db";
import { generateText, aiConfigured } from "@/lib/ai/providers";
import { sendMail } from "@/lib/email";
import { rateLimit } from "@/lib/rate-limit";
import { addDays, dateToYmd, isValidHm, todayIn, toZoned, weekday, zonedToUtc } from "@/lib/time";
import { createEventFor, createPageFor, createTaskFor, notifyUser, resolveDate, tzFor } from "./effects";
import { RuleInput, Step, Trigger, type TriggerType } from "./types";

type Vars = Record<string, string>;
type LogEntry = { step: string; ok: boolean; message: string };

/** Fills {{name}} placeholders from vars; unknown names become empty. */
export function render(template: string, vars: Vars) {
  return template.replace(/\{\{\s*([\w.<>-]+)\s*\}\}/g, (_m, k: string) => vars[k] ?? "");
}

/** Flattens an event payload into event.* variables (nested JSON as dotted names, depth 3). */
function eventVars(data: Record<string, unknown>): Vars {
  const out: Vars = {};
  const walk = (obj: unknown, prefix: string, depth: number) => {
    if (obj === null || obj === undefined) return;
    if (typeof obj !== "object" || depth > 3) {
      out[prefix] = String(obj).slice(0, 20_000);
      return;
    }
    if (Array.isArray(obj)) {
      out[prefix] = JSON.stringify(obj).slice(0, 20_000);
      return;
    }
    for (const [k, v] of Object.entries(obj as Record<string, unknown>).slice(0, 100)) walk(v, `${prefix}.${k}`, depth + 1);
  };
  walk(data, "event", 0);
  return out;
}

function matches(trigger: Trigger, data: Record<string, unknown>) {
  const s = (k: string) => String(data[k] ?? "");
  switch (trigger.type) {
    case "whatsapp.insight":
      return (!trigger.group.trim() || s("group").toLowerCase().includes(trigger.group.trim().toLowerCase())) && (!trigger.kinds.length || trigger.kinds.includes(s("kind") as never));
    case "file.added":
      return (!trigger.nameContains.trim() || s("name").toLowerCase().includes(trigger.nameContains.trim().toLowerCase())) && (trigger.source === "any" || s("source") === trigger.source);
    case "page.row_changed":
      return s("databaseId") === trigger.databaseId && s("propId") === trigger.propId && (!trigger.value || s("valueId") === trigger.value);
    default:
      return true;
  }
}

/** Called by the app when something happens; runs the user's enabled automations listening for it. */
export async function emitEvent(userId: string, type: Exclude<TriggerType, "manual" | "schedule" | "webhook">, data: Record<string, unknown>) {
  try {
    const rules = await db.automationRule.findMany({ where: { userId, enabled: true, trigger: { path: ["type"], equals: type } } });
    for (const rule of rules) {
      const t = Trigger.safeParse(rule.trigger);
      if (!t.success || !matches(t.data, data)) continue;
      await runRule(rule.id, data);
    }
  } catch (e) {
    // Automations must never break the action that triggered them.
    console.error("emitEvent", type, e);
  }
}

/** Blocks requests to this machine and private networks (the server must not be used to reach them). */
async function assertPublicUrl(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("That URL isn't valid");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https URLs are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error(`Couldn't find ${host}`);
  for (const { address } of addrs) {
    const a = address.toLowerCase();
    const v4 = a.startsWith("::ffff:") ? a.slice(7) : a;
    const [p, q] = v4.split(".").map(Number);
    const privateV4 = isIP(v4) === 4 && (p === 10 || p === 127 || p === 0 || (p === 169 && q === 254) || (p === 172 && q! >= 16 && q! <= 31) || (p === 192 && q === 168) || (p === 100 && q! >= 64 && q! <= 127));
    const privateV6 = isIP(a) === 6 && !a.startsWith("::ffff:") && (a === "::1" || a === "::" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80"));
    if (privateV4 || privateV6) throw new Error("Calls to private or local network addresses aren't allowed");
  }
  return u;
}

async function agendaText(userId: string) {
  const tz = await tzFor(userId);
  const today = todayIn(tz);
  const start = zonedToUtc(today, "00:00", tz);
  const end = zonedToUtc(addDays(today, 1), "00:00", tz);
  const [events, due, overdue] = await Promise.all([
    db.calendarEvent.findMany({ where: { userId, OR: [{ allDay: false, startAt: { gte: start, lt: end } }, { allDay: true, startAt: { lte: new Date(`${today}T00:00:00Z`) }, endAt: { gte: new Date(`${today}T00:00:00Z`) } }] }, orderBy: { startAt: "asc" }, take: 30 }),
    db.task.findMany({ where: { userId, status: { not: "DONE" }, dueDate: new Date(`${today}T00:00:00Z`) }, orderBy: { dueTime: "asc" }, take: 30 }),
    db.task.findMany({ where: { userId, status: { not: "DONE" }, dueDate: { lt: new Date(`${today}T00:00:00Z`) } }, orderBy: { dueDate: "asc" }, take: 20 }),
  ]);
  const lines = [`Agenda for ${today}`];
  lines.push(events.length ? "Events:" : "Events: none");
  for (const e of events) lines.push(`- ${e.allDay ? "All day" : toZoned(e.startAt, tz).hm}: ${e.title}${e.location ? ` (${e.location})` : ""}`);
  lines.push(due.length ? "Tasks due today:" : "Tasks due today: none");
  for (const t of due) lines.push(`- ${t.title}${t.dueTime ? ` by ${t.dueTime}` : ""}`);
  if (overdue.length) {
    lines.push("Overdue:");
    for (const t of overdue) lines.push(`- ${t.title} (was due ${dateToYmd(t.dueDate!)})`);
  }
  return { text: lines.join("\n"), count: events.length + due.length + overdue.length };
}

function check(op: string, left: string, right: string) {
  const l = left.trim().toLowerCase();
  const r = right.trim().toLowerCase();
  switch (op) {
    case "contains": return l.includes(r);
    case "not_contains": return !l.includes(r);
    case "equals": return l === r;
    case "not_empty": return l.length > 0;
    case "is_empty": return l.length === 0;
    default: return false;
  }
}

/** When an automation acts on a WhatsApp finding, the finding counts as added (so it isn't added twice). */
async function markInsight(userId: string, vars: Vars, data: { taskId?: string; eventId?: string; noteId?: string }) {
  const id = vars["event.insightId"];
  if (id) await db.chatInsight.updateMany({ where: { id, userId, status: "NEW" }, data: { status: "ADDED", ...data } });
}

async function runStep(userId: string, step: Step, vars: Vars): Promise<{ message: string; stop?: boolean }> {
  const r = (s: string) => render(s, vars).trim();
  switch (step.type) {
    case "filter": {
      const left = r(step.field);
      const ok = check(step.op, left, r(step.value));
      return ok ? { message: "Condition met" } : { message: `Stopped: "${left.slice(0, 60)}" ${step.op.replace("_", " ")} "${r(step.value).slice(0, 60)}" is false`, stop: true };
    }
    case "create_task": {
      const due = await resolveDate(userId, r(step.due));
      const t = await createTaskFor(userId, { title: r(step.title), notes: r(step.notes), dueDate: due, priority: step.priority });
      Object.assign(vars, { "task.id": t.id, "task.title": t.title, "task.link": `/tasks?task=${t.id}` });
      await markInsight(userId, vars, { taskId: t.id });
      return { message: `Created task "${t.title}"${due ? ` due ${due}` : ""}` };
    }
    case "create_event": {
      const date = await resolveDate(userId, r(step.date));
      if (!date) return { message: "Skipped: no valid date for the event" };
      const time = r(step.time);
      const e = await createEventFor(userId, { title: r(step.title), notes: r(step.notes), date, time: isValidHm(time) ? time : null });
      Object.assign(vars, { "calendar.id": e.id, "calendar.link": `/scheduler?date=${date}&event=${e.id}` });
      await markInsight(userId, vars, { eventId: e.id });
      return { message: `Added "${e.title}" on ${date}${isValidHm(time) ? ` at ${time}` : ""}` };
    }
    case "create_page": {
      const p = await createPageFor(userId, { title: r(step.title) || `From automation, ${new Date().toLocaleString()}`, body: r(step.body), parentId: step.parentId || null });
      Object.assign(vars, { "page.id": p.id, "page.link": `/knowledge/${p.id}` });
      await markInsight(userId, vars, { noteId: p.id });
      return { message: `Created page "${p.title}"` };
    }
    case "notify": {
      const link = r(step.link);
      await notifyUser(userId, { title: r(step.title) || "Automation", body: r(step.body), href: link.startsWith("/") ? link : null });
      return { message: "Sent a notification" };
    }
    case "email_me": {
      if (!(await rateLimit(`auto-mail:${userId}`, 30, 86_400))) throw new Error("Daily email limit reached (30)");
      const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
      const body = r(step.body);
      await sendMail({ to: user.email, subject: r(step.subject).slice(0, 200), text: body, html: `<div style="font-family:sans-serif;white-space:pre-wrap">${body.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</div>` });
      return { message: process.env.SMTP_HOST ? `Emailed ${user.email}` : "Email printed to the server log (no SMTP configured yet)" };
    }
    case "ai": {
      if (!aiConfigured()) throw new Error("No AI provider is configured");
      if (!(await rateLimit(`auto-ai:${userId}`, 60, 3600))) throw new Error("Too many AI steps this hour");
      const out = await generateText({
        system: "You are a step inside the user's personal automation. Follow the instruction and reply with the result only: no preamble. Keep it concise.",
        text: r(step.prompt).slice(0, 30_000),
      });
      vars["ai.text"] = out.text.trim();
      return { message: `AI replied (${out.text.length} characters)` };
    }
    case "agenda": {
      const a = await agendaText(userId);
      Object.assign(vars, { "agenda.text": a.text, "agenda.count": String(a.count) });
      return { message: `Agenda has ${a.count} item${a.count === 1 ? "" : "s"}` };
    }
    case "http": {
      if (!(await rateLimit(`auto-http:${userId}`, 120, 3600))) throw new Error("Too many web calls this hour");
      const url = await assertPublicUrl(r(step.url));
      const body = step.method === "POST" ? render(step.body, Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, JSON.stringify(v).slice(1, -1)]))) : undefined;
      const res = await fetch(url, {
        method: step.method,
        headers: body ? { "content-type": body.trim().startsWith("{") || body.trim().startsWith("[") ? "application/json" : "text/plain" } : undefined,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      const text = (await res.text()).slice(0, 50_000);
      Object.assign(vars, { "http.status": String(res.status), "http.body": text });
      if (!res.ok) throw new Error(`${url.hostname} answered ${res.status}: ${text.slice(0, 120)}`);
      return { message: `${step.method} ${url.hostname} → ${res.status}` };
    }
  }
}

/** Runs one automation now and records the run. */
export async function runRule(ruleId: string, data: Record<string, unknown> = {}) {
  const rule = await db.automationRule.findUnique({ where: { id: ruleId } });
  if (!rule) return null;
  const log: LogEntry[] = [];
  if (!(await rateLimit(`auto-run:${rule.userId}`, 300, 3600))) {
    log.push({ step: "limit", ok: false, message: "Too many automation runs this hour (300)" });
    return db.automationRun.create({ data: { ruleId, userId: rule.userId, status: "FAILED", event: data as object, log, error: log[0]!.message, finishedAt: new Date() } });
  }
  const run = await db.automationRun.create({ data: { ruleId, userId: rule.userId, status: "RUNNING", event: data as object, log: [] } });
  const parsed = RuleInput.safeParse({ name: rule.name, enabled: rule.enabled, trigger: rule.trigger, steps: rule.steps });
  const tz = await tzFor(rule.userId);
  const vars: Vars = { ...eventVars(data), today: todayIn(tz), now: `${todayIn(tz)} ${toZoned(new Date(), tz).hm}` };
  let error: string | null = null;
  if (!parsed.success) error = "This automation's settings are invalid. Open and save it again.";
  else {
    for (const [i, step] of parsed.data.steps.entries()) {
      try {
        const out = await runStep(rule.userId, step, vars);
        log.push({ step: `${i + 1}. ${step.type}`, ok: true, message: out.message });
        if (out.stop) break;
      } catch (e) {
        error = e instanceof Error ? e.message : "Step failed";
        log.push({ step: `${i + 1}. ${step.type}`, ok: false, message: error });
        break;
      }
    }
  }
  const status = error ? "FAILED" : "SUCCESS";
  await db.automationRule.update({ where: { id: ruleId }, data: { lastRunAt: new Date(), lastStatus: status, runCount: { increment: 1 } } });
  if (error) await notifyUser(rule.userId, { title: `⚠️ Automation failed: ${rule.name}`, body: error, href: `/automation/${ruleId}` });
  // Keep the last 50 runs per automation.
  const old = await db.automationRun.findMany({ where: { ruleId }, orderBy: { startedAt: "desc" }, skip: 50, select: { id: true } });
  if (old.length) await db.automationRun.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  return db.automationRun.update({ where: { id: run.id }, data: { status, log, error, finishedAt: new Date() } });
}

/** The next time a schedule fires after `from`, in the user's timezone. */
export function nextRunAt(trigger: Trigger, tz: string, from = new Date()): Date | null {
  if (trigger.type !== "schedule") return null;
  if (trigger.every === "hour") {
    const minute = Number(trigger.time.slice(3));
    const d = new Date(from);
    d.setUTCSeconds(0, 0);
    // The zone's minute offset is the same for every hour of a day in practically every timezone.
    const local = toZoned(d, tz);
    const delta = (minute - Number(local.hm.slice(3)) + 60) % 60 || 60;
    return new Date(d.getTime() + delta * 60_000);
  }
  let day = toZoned(from, tz).ymd;
  for (let i = 0; i < 9; i++, day = addDays(day, 1)) {
    const at = zonedToUtc(day, trigger.time, tz);
    if (at <= from) continue;
    const wd = weekday(day);
    if (trigger.every === "weekday" && (wd === 0 || wd === 6)) continue;
    if (trigger.every === "week" && wd !== trigger.day) continue;
    return at;
  }
  return null;
}

/** Runs scheduled automations that are due (for one user, or everyone from the cron route). */
export async function runDueSchedules(userId?: string) {
  const now = new Date();
  const due = await db.automationRule.findMany({ where: { enabled: true, nextRunAt: { lte: now }, ...(userId ? { userId } : {}) }, take: 50 });
  let ran = 0;
  for (const rule of due) {
    const t = Trigger.safeParse(rule.trigger);
    const tz = await tzFor(rule.userId);
    const next = t.success ? nextRunAt(t.data, tz, now) : null;
    // Claim it by moving nextRunAt on, so a second poller can't run it too.
    const claimed = await db.automationRule.updateMany({ where: { id: rule.id, nextRunAt: rule.nextRunAt }, data: { nextRunAt: next } });
    if (!claimed.count) continue;
    await runRule(rule.id, { scheduledFor: rule.nextRunAt?.toISOString() });
    ran++;
  }
  return ran;
}
