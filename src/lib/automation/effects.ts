import "server-only";
import { db } from "@/lib/db";
import { initialRowProps, parseDbSchema } from "@/lib/knowledge/pages";
import { taskRemindAt, userTimezone } from "@/lib/tasks/server";
import { addDays, isValidHm, isValidYmd, todayIn, ymdToDate, zonedToUtc } from "@/lib/time";

/** Small building blocks that WhatsApp insights and automation steps share. Each checks ownership itself. */

export async function tzFor(userId: string) {
  return userTimezone((await db.profile.findUnique({ where: { userId }, select: { timezone: true } }))?.timezone);
}

export async function createTaskFor(userId: string, t: { title: string; notes?: string | null; dueDate?: string | null; dueTime?: string | null; priority?: "NONE" | "LOW" | "MEDIUM" | "HIGH" | "URGENT" }) {
  const tz = await tzFor(userId);
  const today = todayIn(tz);
  const dueDate = isValidYmd(t.dueDate) ? t.dueDate : null;
  const dueTime = dueDate && isValidHm(t.dueTime) ? t.dueTime : null;
  const last = await db.task.findFirst({ where: { userId, status: "TODO" }, orderBy: { position: "desc" }, select: { position: true } });
  return db.task.create({
    data: {
      userId,
      title: t.title.trim().slice(0, 300) || "Untitled task",
      notes: t.notes?.trim().slice(0, 5000) || null,
      priority: t.priority ?? "NONE",
      dueDate: dueDate ? ymdToDate(dueDate) : null,
      dueTime,
      remindAt: dueDate && dueDate >= today ? taskRemindAt(dueDate, dueTime, dueTime ? 60 : 1440, tz) : null,
      position: (last?.position ?? 0) + 1,
    },
    select: { id: true, title: true },
  });
}

export async function createEventFor(userId: string, e: { title: string; notes?: string | null; location?: string | null; date: string; time?: string | null; minutes?: number }) {
  const tz = await tzFor(userId);
  const timed = isValidHm(e.time);
  const startAt = timed ? zonedToUtc(e.date, e.time!, tz) : ymdToDate(e.date);
  const endAt = timed ? new Date(startAt.getTime() + (e.minutes ?? 60) * 60_000) : ymdToDate(e.date);
  // A reminder an hour before timed events, at 09:00 for all-day ones.
  const remindAt = new Date((timed ? startAt : zonedToUtc(e.date, "09:00", tz)).getTime() - (timed ? 60 : 0) * 60_000);
  return db.calendarEvent.create({
    data: {
      userId,
      title: e.title.trim().slice(0, 200) || "Untitled event",
      notes: e.notes?.trim().slice(0, 5000) || null,
      location: e.location?.trim().slice(0, 200) || null,
      startAt,
      endAt,
      allDay: !timed,
      reminderMinutes: timed ? 60 : 0,
      remindAt,
    },
    select: { id: true, title: true },
  });
}

/** A page at the top level, inside a page, or as a row of a database. */
export async function createPageFor(userId: string, p: { title: string; body?: string | null; parentId?: string | null; tags?: string[]; url?: string | null }) {
  let props: object | undefined;
  if (p.parentId) {
    const parent = await db.note.findFirst({ where: { id: p.parentId, userId }, select: { isDatabase: true, dbSchema: true } });
    if (!parent) throw new Error("The page or database to add to no longer exists");
    if (parent.isDatabase) props = initialRowProps(parseDbSchema(parent.dbSchema));
  }
  const last = await db.note.findFirst({ where: { userId, parentId: p.parentId ?? null }, orderBy: { position: "desc" }, select: { position: true } });
  return db.note.create({
    data: {
      userId,
      title: p.title.trim().slice(0, 300),
      body: (p.body ?? "").slice(0, 100_000),
      parentId: p.parentId ?? null,
      tags: p.tags ?? [],
      url: p.url ?? null,
      position: (last?.position ?? 0) + 1,
      ...(props ? { props } : {}),
    },
    select: { id: true, title: true },
  });
}

export async function notifyUser(userId: string, n: { title: string; body?: string | null; href?: string | null }) {
  return db.notification.create({
    data: { userId, title: n.title.slice(0, 200), body: n.body?.slice(0, 1000) || null, href: n.href || null },
    select: { id: true },
  });
}

/** "+3" → three days from today; a YYYY-MM-DD passes through. */
export async function resolveDate(userId: string, v: string | null | undefined) {
  if (!v) return null;
  const s = v.trim();
  if (isValidYmd(s)) return s;
  const m = /^([+-]?\d{1,3})$/.exec(s);
  if (m) return addDays(todayIn(await tzFor(userId)), Number(m[1]));
  return null;
}
