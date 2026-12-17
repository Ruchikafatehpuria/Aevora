import "server-only";
import { db } from "@/lib/db";

export type TreePage = { id: string; title: string; icon: string | null; parentId: string | null; isDatabase: boolean; pinned: boolean };

/**
 * Pages for the sidebar. Database rows and saved links stay out of it:
 * rows live in their database's table, links in Knowledge.
 */
export async function pageTree(userId: string): Promise<TreePage[]> {
  return db.$queryRaw<TreePage[]>`
    SELECT n.id, n.title, n.icon, n."parentId", n."isDatabase", n.pinned
    FROM "notes" n
    LEFT JOIN "notes" p ON p.id = n."parentId"
    WHERE n."userId" = ${userId}
      AND (p.id IS NULL OR p."isDatabase" = false)
      AND (n.url IS NULL OR n."parentId" IS NOT NULL)
    ORDER BY n.position ASC, n."createdAt" ASC
    LIMIT 1000`;
}

/** The chain of pages above a page, top first. */
export async function ancestors(userId: string, id: string) {
  const rows = await db.$queryRaw<{ id: string; title: string; icon: string | null; isDatabase: boolean; depth: number }[]>`
    WITH RECURSIVE up AS (
      SELECT id, title, icon, "isDatabase", "parentId", 0 AS depth FROM "notes" WHERE id = ${id} AND "userId" = ${userId}
      UNION ALL
      SELECT n.id, n.title, n.icon, n."isDatabase", n."parentId", up.depth + 1
      FROM "notes" n JOIN up ON n.id = up."parentId"
      WHERE n."userId" = ${userId} AND up.depth < 30
    )
    SELECT id, title, icon, "isDatabase", depth FROM up WHERE depth > 0 ORDER BY depth DESC`;
  return rows.map((r) => ({ id: r.id, title: r.title, icon: r.icon, isDatabase: r.isDatabase }));
}

/** How many pages sit anywhere below a page (deleted along with it). */
export async function descendantCount(userId: string, id: string) {
  const [row] = await db.$queryRaw<{ n: number }[]>`
    WITH RECURSIVE down AS (
      SELECT id, 0 AS depth FROM "notes" WHERE "parentId" = ${id} AND "userId" = ${userId}
      UNION ALL
      SELECT n.id, down.depth + 1 FROM "notes" n JOIN down ON n."parentId" = down.id WHERE down.depth < 30
    )
    SELECT COUNT(*)::int AS n FROM down`;
  return row?.n ?? 0;
}
