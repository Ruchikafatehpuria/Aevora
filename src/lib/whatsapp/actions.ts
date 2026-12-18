"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createEventFor, createPageFor, createTaskFor } from "@/lib/automation/effects";
import { scanGroup } from "./scan";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function refresh() {
  revalidatePath("/whatsapp");
}

export async function setWatched(groupId: string, watched: boolean): Promise<Result> {
  const user = await requireUser();
  const res = await db.whatsappGroup.updateMany({ where: { id: groupId, userId: user.id }, data: { watched } });
  if (!res.count) return { ok: false, error: "This chat no longer exists." };
  // Start reading straight away when a group is first watched.
  if (watched) after(() => scanGroup(user.id, groupId).then(() => undefined));
  refresh();
  return { ok: true };
}

export async function scanNow(groupId: string): Promise<Result<{ added: number; note: string | null }>> {
  const user = await requireUser();
  if (!(await rateLimit(`wa-scan:${user.id}`, 20, 3600))) return { ok: false, error: "You've read groups a lot this hour. Please wait a bit." };
  const res = await scanGroup(user.id, groupId);
  refresh();
  revalidatePath("/", "layout");
  return res;
}

/** Turns a found item into a task, calendar event or Knowledge page. */
export async function addInsight(id: string, as: "task" | "event" | "page"): Promise<Result<{ href: string }>> {
  const user = await requireUser();
  const i = await db.chatInsight.findFirst({ where: { id, userId: user.id }, include: { group: { select: { name: true } } } });
  if (!i) return { ok: false, error: "This item no longer exists." };
  // Already added this way: open it instead of making a copy (double clicks, a second tab).
  if (as === "task" && i.taskId) return { ok: true, href: `/tasks?task=${i.taskId}` };
  if (as === "event" && i.eventId && i.date) return { ok: true, href: `/scheduler?date=${i.date}&event=${i.eventId}` };
  if (as === "page" && i.noteId) return { ok: true, href: `/knowledge/${i.noteId}` };
  if (!(await rateLimit(`insight-add:${id}:${as}`, 1, 20))) return { ok: false, error: "Already adding this. Give it a second." };
  const source = [i.sender ? `From ${i.sender}` : null, `in ${i.group.name}`].filter(Boolean).join(" ");
  const notes = [i.detail, i.url, i.evidence ? `“${i.evidence}”` : null, source].filter(Boolean).join("\n");
  let href: string;
  if (as === "task") {
    const t = await createTaskFor(user.id, { title: i.title, notes, dueDate: i.date, dueTime: i.time });
    await db.chatInsight.update({ where: { id }, data: { status: "ADDED", taskId: t.id } });
    href = `/tasks?task=${t.id}`;
    revalidatePath("/tasks");
  } else if (as === "event") {
    if (!i.date) return { ok: false, error: "This item has no date, so it can't go on the calendar. Add it as a task instead." };
    const e = await createEventFor(user.id, { title: i.title, notes, date: i.date, time: i.time });
    await db.chatInsight.update({ where: { id }, data: { status: "ADDED", eventId: e.id } });
    href = `/scheduler?date=${i.date}&event=${e.id}`;
    revalidatePath("/scheduler");
  } else {
    const p = await createPageFor(user.id, { title: i.title, body: notes, url: i.url, tags: ["whatsapp"] });
    await db.chatInsight.update({ where: { id }, data: { status: "ADDED", noteId: p.id } });
    href = `/knowledge/${p.id}`;
    revalidatePath("/", "layout");
  }
  refresh();
  return { ok: true, href };
}

export async function dismissInsight(id: string, dismissed = true): Promise<Result> {
  const user = await requireUser();
  // Only moves between "to review" and "dismissed": an added item stays added.
  await db.chatInsight.updateMany({ where: { id, userId: user.id, status: dismissed ? "NEW" : "DISMISSED" }, data: { status: dismissed ? "DISMISSED" : "NEW" } });
  refresh();
  return { ok: true };
}

export async function dismissAll(groupId: string | null): Promise<Result> {
  const user = await requireUser();
  await db.chatInsight.updateMany({ where: { userId: user.id, status: "NEW", ...(groupId ? { groupId } : {}) }, data: { status: "DISMISSED" } });
  refresh();
  return { ok: true };
}
