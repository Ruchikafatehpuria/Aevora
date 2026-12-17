"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { parseDbSchema } from "@/lib/knowledge/pages";
import { tzFor } from "./effects";
import { nextRunAt, runRule } from "./engine";
import { RuleInput, TEMPLATES } from "./types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const MAX_RULES = 100;
const newToken = () => randomBytes(24).toString("base64url");

function refresh(id?: string) {
  revalidatePath("/automation");
  if (id) revalidatePath(`/automation/${id}`);
}

export async function saveRule(id: string | null, raw: unknown): Promise<Result<{ id: string }>> {
  const user = await requireUser();
  const parsed = RuleInput.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return { ok: false, error: issue.message };
  }
  const v = parsed.data;
  if (v.trigger.type === "page.row_changed") {
    const ok = await db.note.count({ where: { id: v.trigger.databaseId, userId: user.id, isDatabase: true } });
    if (!ok) return { ok: false, error: "Choose one of your databases." };
  }
  for (const s of v.steps) {
    if (s.type === "create_page" && s.parentId && !(await db.note.count({ where: { id: s.parentId, userId: user.id } }))) return { ok: false, error: "The page to add to no longer exists." };
  }
  const tz = await tzFor(user.id);
  const data = {
    name: v.name,
    enabled: v.enabled,
    trigger: v.trigger,
    steps: v.steps,
    nextRunAt: v.enabled ? nextRunAt(v.trigger, tz) : null,
  };
  if (id) {
    const existing = await db.automationRule.findFirst({ where: { id, userId: user.id }, select: { hookToken: true } });
    if (!existing) return { ok: false, error: "This automation no longer exists." };
    await db.automationRule.update({ where: { id }, data: { ...data, hookToken: v.trigger.type === "webhook" ? (existing.hookToken ?? newToken()) : null } });
    refresh(id);
    return { ok: true, id };
  }
  if ((await db.automationRule.count({ where: { userId: user.id } })) >= MAX_RULES) return { ok: false, error: `You can have up to ${MAX_RULES} automations.` };
  const rule = await db.automationRule.create({ data: { ...data, userId: user.id, hookToken: v.trigger.type === "webhook" ? newToken() : null } });
  refresh();
  return { ok: true, id: rule.id };
}

export async function createFromTemplate(index: number): Promise<Result<{ id: string }>> {
  const t = TEMPLATES[index];
  if (!t) return { ok: false, error: "Unknown template." };
  return saveRule(null, t.rule);
}

export async function setRuleEnabled(id: string, enabled: boolean): Promise<Result> {
  const user = await requireUser();
  const rule = await db.automationRule.findFirst({ where: { id, userId: user.id } });
  if (!rule) return { ok: false, error: "This automation no longer exists." };
  const parsed = RuleInput.safeParse({ name: rule.name, enabled, trigger: rule.trigger, steps: rule.steps });
  const next = enabled && parsed.success ? nextRunAt(parsed.data.trigger, await tzFor(user.id)) : null;
  await db.automationRule.update({ where: { id }, data: { enabled, nextRunAt: next } });
  refresh(id);
  return { ok: true };
}

export async function deleteRule(id: string): Promise<Result> {
  const user = await requireUser();
  await db.automationRule.deleteMany({ where: { id, userId: user.id } });
  refresh();
  return { ok: true };
}

export async function runRuleNow(id: string): Promise<Result<{ status: string; error: string | null }>> {
  const user = await requireUser();
  if (!(await rateLimit(`auto-manual:${user.id}`, 60, 3600))) return { ok: false, error: "You've run automations a lot this hour. Please wait a bit." };
  const rule = await db.automationRule.findFirst({ where: { id, userId: user.id }, select: { id: true } });
  if (!rule) return { ok: false, error: "This automation no longer exists." };
  const run = await runRule(id, { manual: true, title: "Test run", detail: "This is a test run started by you.", date: "", time: "" });
  refresh(id);
  revalidatePath("/", "layout");
  return { ok: true, status: run?.status ?? "FAILED", error: run?.error ?? null };
}

export async function regenerateHookToken(id: string): Promise<Result> {
  const user = await requireUser();
  const res = await db.automationRule.updateMany({ where: { id, userId: user.id, hookToken: { not: null } }, data: { hookToken: newToken() } });
  if (!res.count) return { ok: false, error: "This automation has no webhook." };
  refresh(id);
  return { ok: true };
}

/** Databases and their select/status properties, for the "row changes" trigger and "add to" pickers. */
export async function listTargets(): Promise<Result<{ pages: { id: string; title: string; isDatabase: boolean; props: { id: string; name: string; options: { id: string; name: string }[] }[] }[] }>> {
  const user = await requireUser();
  const notes = await db.note.findMany({
    where: { userId: user.id, url: null, OR: [{ parentId: null }, { parent: { isDatabase: false } }] },
    select: { id: true, title: true, isDatabase: true, dbSchema: true },
    orderBy: { updatedAt: "desc" },
    take: 300,
  });
  return {
    ok: true,
    pages: notes.map((n) => ({
      id: n.id,
      title: n.title || "Untitled",
      isDatabase: n.isDatabase,
      props: n.isDatabase
        ? parseDbSchema(n.dbSchema).props.filter((p) => p.type === "select" || p.type === "status").map((p) => ({ id: p.id, name: p.name, options: (p.options ?? []).map((o) => ({ id: o.id, name: o.name })) }))
        : [],
    })),
  };
}
