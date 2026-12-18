import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseDbSchema, propsSummary, type RowProps } from "@/lib/knowledge/pages";
import { ancestors, descendantCount } from "@/lib/knowledge/tree";
import { PageView } from "@/components/knowledge/page-view";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const p = await db.note.findFirst({ where: { id, userId: user.id }, select: { title: true, icon: true } });
  return { title: p ? `${p.icon ? `${p.icon} ` : ""}${p.title || "Untitled"}` : "Page not found" };
}

/** Ids of pages that pageLink blocks in a document point to. */
function linkedIds(content: unknown): string[] {
  const out: string[] = [];
  const walk = (blocks: unknown) => {
    if (!Array.isArray(blocks)) return;
    for (const b of blocks as { type?: string; props?: { pageId?: unknown }; children?: unknown }[]) {
      if (b?.type === "pageLink" && typeof b.props?.pageId === "string") out.push(b.props.pageId);
      walk(b?.children);
    }
  };
  walk(content);
  return out.slice(0, 200);
}

export default async function KnowledgePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const page = await db.note.findFirst({ where: { id, userId: user.id }, include: { parent: { select: { id: true, isDatabase: true, dbSchema: true } } } });
  if (!page) notFound();

  const refs = linkedIds(page.content);
  const [crumbs, children, rows, descendants] = await Promise.all([
    ancestors(user.id, id),
    page.isDatabase
      ? []
      : db.note.findMany({
          where: { userId: user.id, OR: [{ parentId: id }, { id: { in: refs } }] },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          select: { id: true, title: true, icon: true, isDatabase: true, parentId: true },
          take: 500,
        }),
    page.isDatabase
      ? db.note.findMany({ where: { userId: user.id, parentId: id }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, icon: true, props: true, propsText: true }, take: 1000 })
      : [],
    descendantCount(user.id, id),
  ]);
  if (page.isDatabase) {
    // Rows saved before row values were searchable get their search text now.
    const schema = parseDbSchema(page.dbSchema);
    const stale = rows.flatMap((r) => {
      const text = propsSummary(schema, (r.props as RowProps | null) ?? {});
      return text !== r.propsText ? [{ id: r.id, text }] : [];
    });
    if (stale.length) await db.$transaction(stale.map((r) => db.note.update({ where: { id: r.id }, data: { propsText: r.text } })));
  }

  return (
    <PageView
      key={page.id}
      page={{
        id: page.id,
        title: page.title,
        icon: page.icon,
        cover: page.cover,
        content: Array.isArray(page.content) ? (page.content as unknown[]) : null,
        body: page.body,
        url: page.url,
        tags: page.tags,
        pinned: page.pinned,
        sensitive: page.sensitive,
        isDatabase: page.isDatabase,
        dbSchema: page.isDatabase ? parseDbSchema(page.dbSchema) : null,
        props: (page.props as RowProps | null) ?? {},
        createdAt: page.createdAt.toISOString(),
        updatedAt: page.updatedAt.toISOString(),
      }}
      crumbs={crumbs}
      parentDb={page.parent?.isDatabase ? { id: page.parent.id, schema: parseDbSchema(page.parent.dbSchema) } : null}
      subPages={children}
      rows={rows.map((r) => ({ id: r.id, title: r.title, icon: r.icon, props: (r.props as RowProps | null) ?? {} }))}
      descendants={descendants}
    />
  );
}
