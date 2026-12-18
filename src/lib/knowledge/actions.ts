"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { normalizeTags, normalizeUrl } from "./shared";
import { fire } from "@/lib/automation/hooks";
import { COVERS, DbSchema, coerceValue, convertValue, defaultDbSchema, initialRowProps, parseDbSchema, propsSummary, type RowProps } from "./pages";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const MAX_NOTES = 5000;
const MAX_CONTENT = 2_000_000;
const MAX_DEPTH = 30;

const Patch = z.object({
  title: z.string().max(300).optional(),
  // The markdown copy of a page; longer pages are trimmed for search and AI only.
  body: z.string().max(1_000_000).optional(),
  content: z.array(z.unknown()).nullable().optional(),
  url: z.string().max(2000).nullable().optional(),
  tags: z.array(z.string()).max(50).optional(),
  pinned: z.boolean().optional(),
  sensitive: z.boolean().optional(),
  icon: z.string().max(16).nullable().optional(),
  cover: z.string().max(40).nullable().optional(),
});
export type NotePatch = z.infer<typeof Patch>;

function clean(p: NotePatch): Result<{ data: Record<string, unknown> }> {
  const data: Record<string, unknown> = {};
  if (p.title !== undefined) data.title = p.title.trim();
  if (p.body !== undefined) data.body = p.body.slice(0, 100_000);
  if (p.content !== undefined) {
    if (p.content !== null && JSON.stringify(p.content).length > MAX_CONTENT) return { ok: false, error: "This page is too long to save. Split it into sub-pages." };
    data.content = p.content === null ? Prisma.DbNull : (p.content as Prisma.InputJsonValue);
  }
  if (p.url !== undefined) {
    if (p.url === null || !p.url.trim()) data.url = null;
    else {
      const u = normalizeUrl(p.url);
      if (!u) return { ok: false, error: "That doesn't look like a web link (http or https)." };
      data.url = u;
    }
  }
  if (p.tags !== undefined) data.tags = normalizeTags(p.tags);
  if (p.pinned !== undefined) data.pinned = p.pinned;
  if (p.sensitive !== undefined) data.sensitive = p.sensitive;
  if (p.icon !== undefined) data.icon = p.icon?.trim() || null;
  if (p.cover !== undefined) {
    if (p.cover !== null && !(p.cover in COVERS)) return { ok: false, error: "Unknown cover." };
    data.cover = p.cover;
  }
  return { ok: true, data };
}

/** The sidebar tree shows titles and icons, so changes to those refresh the whole app layout. */
function refresh(all: boolean) {
  if (all) revalidatePath("/", "layout");
  else revalidatePath("/knowledge");
}

async function ownedPage(userId: string, id: string) {
  return db.note.findFirst({ where: { id, userId }, select: { id: true, isDatabase: true, dbSchema: true, parentId: true, props: true } });
}

/** How many levels deep a page is (0 at the top). */
async function depthOf(userId: string, id: string) {
  const [row] = await db.$queryRaw<{ d: number }[]>`
    WITH RECURSIVE up AS (
      SELECT "parentId", 0 AS depth FROM "notes" WHERE id = ${id} AND "userId" = ${userId}
      UNION ALL
      SELECT n."parentId", up.depth + 1 FROM "notes" n JOIN up ON n.id = up."parentId" WHERE up.depth < 40
    )
    SELECT MAX(depth)::int AS d FROM up`;
  return row?.d ?? 0;
}

export async function createNote(
  raw: NotePatch & { parentId?: string | null; isDatabase?: boolean; props?: RowProps } = {},
): Promise<Result<{ id: string }>> {
  const user = await requireUser();
  const { parentId, isDatabase, props, ...rest } = raw;
  const parsed = Patch.safeParse(rest);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  if (!(await rateLimit(`note:${user.id}`, 300, 3600))) return { ok: false, error: "You've created a lot of pages this hour. Please wait a bit." };
  if ((await db.note.count({ where: { userId: user.id } })) >= MAX_NOTES) return { ok: false, error: `You can keep up to ${MAX_NOTES} pages.` };
  const c = clean(parsed.data);
  if (!c.ok) return c;
  // A saved link without a title is named after its site.
  if (c.data.url && !c.data.title) c.data.title = new URL(c.data.url as string).hostname.replace(/^www\./, "");

  let rowProps: RowProps | undefined;
  let propsText = "";
  if (parentId) {
    const parent = await ownedPage(user.id, parentId);
    if (!parent) return { ok: false, error: "The parent page no longer exists." };
    if ((await depthOf(user.id, parentId)) >= MAX_DEPTH) return { ok: false, error: `Pages can be nested up to ${MAX_DEPTH} levels deep.` };
    if (parent.isDatabase) {
      const schema = parseDbSchema(parent.dbSchema);
      rowProps = initialRowProps(schema, props);
      propsText = propsSummary(schema, rowProps);
    }
  }
  const last = await db.note.findFirst({ where: { userId: user.id, parentId: parentId ?? null }, orderBy: { position: "desc" }, select: { position: true } });

  const note = await db.note.create({
    data: {
      userId: user.id,
      ...c.data,
      parentId: parentId ?? null,
      position: (last?.position ?? 0) + 1,
      ...(isDatabase ? { isDatabase: true, dbSchema: defaultDbSchema(), title: (c.data.title as string) || "Untitled database" } : {}),
      ...(rowProps ? { props: rowProps, propsText } : {}),
    },
    select: { id: true },
  });
  refresh(true);
  return { ok: true, id: note.id };
}

export async function updateNote(id: string, raw: NotePatch): Promise<Result<{ updatedAt: string }>> {
  const user = await requireUser();
  const parsed = Patch.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  const c = clean(parsed.data);
  if (!c.ok) return c;
  const res = await db.note.updateMany({ where: { id, userId: user.id }, data: c.data });
  if (!res.count) return { ok: false, error: "This page no longer exists." };
  const p = parsed.data;
  // Typing in the editor saves often; only changes the sidebar shows refresh the layout.
  if (p.title !== undefined || p.icon !== undefined || p.pinned !== undefined || p.url !== undefined || p.tags !== undefined || p.sensitive !== undefined) refresh(true);
  return { ok: true, updatedAt: new Date().toISOString() };
}

export async function deleteNote(id: string): Promise<Result> {
  const user = await requireUser();
  // Sub-pages and database rows go with it (cascade).
  await db.note.deleteMany({ where: { id, userId: user.id } });
  refresh(true);
  revalidatePath("/overview");
  return { ok: true };
}

/** Moves a page under another page (or a database, making it a row), or to the top level with null. */
export async function movePage(id: string, parentId: string | null): Promise<Result> {
  const user = await requireUser();
  const page = await ownedPage(user.id, id);
  if (!page) return { ok: false, error: "This page no longer exists." };
  if (parentId === page.parentId) return { ok: true };
  let props: RowProps | null = null;
  let propsText = "";
  if (parentId) {
    if (parentId === id) return { ok: false, error: "A page can't go inside itself." };
    const target = await ownedPage(user.id, parentId);
    if (!target) return { ok: false, error: "That page no longer exists." };
    // Refuse to move a page into one of its own sub-pages.
    let cur: string | null = target.parentId;
    for (let depth = 0; cur; depth++) {
      if (cur === id || depth > MAX_DEPTH) return { ok: false, error: "A page can't go inside one of its own sub-pages." };
      cur = (await db.note.findFirst({ where: { id: cur, userId: user.id }, select: { parentId: true } }))?.parentId ?? null;
    }
    if ((await depthOf(user.id, parentId)) >= MAX_DEPTH) return { ok: false, error: `Pages can be nested up to ${MAX_DEPTH} levels deep.` };
    if (target.isDatabase) {
      // Values carry over where the new database has a matching property (same id, or the same name).
      const schema = parseDbSchema(target.dbSchema);
      const old = (page.props as RowProps | null) ?? {};
      const from = page.parentId ? await ownedPage(user.id, page.parentId) : null;
      const fromSchema = from?.isDatabase ? parseDbSchema(from.dbSchema) : null;
      const preset: RowProps = {};
      for (const p of schema.props) {
        const src = fromSchema?.props.find((q) => q.id === p.id) ?? fromSchema?.props.find((q) => q.name.toLowerCase() === p.name.toLowerCase());
        if (src && src.id in old) preset[p.id] = convertValue(src, p, old[src.id]);
      }
      props = initialRowProps(schema, preset);
      propsText = propsSummary(schema, props);
    }
  }
  const last = await db.note.findFirst({ where: { userId: user.id, parentId }, orderBy: { position: "desc" }, select: { position: true } });
  await db.note.update({
    where: { id },
    data: { parentId, position: (last?.position ?? 0) + 1, props: props ?? Prisma.DbNull, propsText },
  });
  refresh(true);
  return { ok: true };
}

/** Saves a database's properties and view settings. */
export async function updateDatabase(id: string, raw: unknown): Promise<Result> {
  const user = await requireUser();
  const parsed = DbSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  const ids = parsed.data.props.map((p) => p.id);
  if (new Set(ids).size !== ids.length) return { ok: false, error: "Two properties share an id." };
  const current = await db.note.findFirst({ where: { id, userId: user.id, isDatabase: true }, select: { dbSchema: true } });
  if (!current) return { ok: false, error: "This database no longer exists." };
  const before = parseDbSchema(current.dbSchema);
  const next = parsed.data;
  if (JSON.stringify(before.props) === JSON.stringify(next.props)) {
    await db.note.update({ where: { id }, data: { dbSchema: next } });
  } else {
    // Properties changed: convert row values to the new types and options, drop removed ones, refresh the search text.
    const rows = await db.note.findMany({ where: { parentId: id, userId: user.id }, select: { id: true, props: true } });
    await db.$transaction(async (tx) => {
      await tx.note.update({ where: { id }, data: { dbSchema: next } });
      for (const r of rows) {
        const old = (r.props as RowProps | null) ?? {};
        const props: RowProps = {};
        for (const p of next.props) {
          const was = before.props.find((q) => q.id === p.id);
          if (was) props[p.id] = convertValue(was, p, old[p.id]);
        }
        await tx.note.update({ where: { id: r.id }, data: { props, propsText: propsSummary(next, props) } });
      }
    }, { timeout: 60_000 });
  }
  refresh(false);
  return { ok: true };
}

/** Sets one property on a database row. */
export async function setRowProp(rowId: string, propId: string, value: unknown): Promise<Result> {
  const user = await requireUser();
  const row = await db.note.findFirst({ where: { id: rowId, userId: user.id }, select: { title: true, props: true, parent: { select: { id: true, title: true, isDatabase: true, dbSchema: true } } } });
  if (!row?.parent?.isDatabase) return { ok: false, error: "This row no longer exists." };
  const prop = parseDbSchema(row.parent.dbSchema).props.find((p) => p.id === propId);
  if (!prop) return { ok: false, error: "That property was removed." };
  const before = ((row.props as RowProps | null) ?? {})[propId] ?? null;
  const after = coerceValue(prop, value);
  const props = { ...((row.props as RowProps | null) ?? {}), [propId]: after };
  await db.note.update({ where: { id: rowId }, data: { props, propsText: propsSummary(parseDbSchema(row.parent.dbSchema), props) } });
  if ((prop.type === "select" || prop.type === "status") && before !== after) {
    fire(user.id, "page.row_changed", {
      title: row.title || "Untitled",
      database: row.parent.title || "Untitled database",
      databaseId: row.parent.id,
      property: prop.name,
      propId,
      value: prop.options?.find((o) => o.id === after)?.name ?? "",
      valueId: after ?? "",
      link: `/knowledge/${rowId}`,
    });
  }
  refresh(false);
  return { ok: true };
}

/** Saves a new order of sibling pages or rows. */
export async function reorderPages(ids: string[]): Promise<Result> {
  const user = await requireUser();
  if (ids.length > 1000) return { ok: false, error: "Too many pages." };
  await db.$transaction(ids.map((id, i) => db.note.updateMany({ where: { id, userId: user.id }, data: { position: i + 1 } })));
  refresh(true);
  return { ok: true };
}

/** Pages a page can be moved into (the move dialog). */
export async function listMoveTargets(): Promise<Result<{ pages: { id: string; title: string; icon: string | null; isDatabase: boolean; parentId: string | null }[] }>> {
  const user = await requireUser();
  const { pageTree } = await import("./tree");
  const pages = await pageTree(user.id);
  return { ok: true, pages: pages.filter((p) => p.inTree).map((p) => ({ id: p.id, title: p.title, icon: p.icon, isDatabase: p.isDatabase, parentId: p.parentId })) };
}
