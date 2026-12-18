import "server-only";
import { db } from "@/lib/db";

export type TreePage = { id: string; title: string; icon: string | null; parentId: string | null; isDatabase: boolean; pinned: boolean; inTree: boolean };

/**
 * Pages for the sidebar: everything reachable from the top-level pages without entering a database (rows, and
 * pages inside rows, live in their database's table; top-level saved links live in Knowledge). Favorites that
 * aren't in the tree (a starred row) come too, with inTree false.
 */
export async function pageTree(userId: string): Promise<TreePage[]> {
  return db.$queryRaw<TreePage[]>`
    WITH RECURSIVE t AS (
      SELECT id, title, icon, "parentId", "isDatabase", pinned, position, "createdAt", 0 AS depth
      FROM "notes" WHERE "userId" = ${userId} AND "parentId" IS NULL AND url IS NULL
      UNION ALL
      SELECT n.id, n.title, n.icon, n."parentId", n."isDatabase", n.pinned, n.position, n."createdAt", t.depth + 1
      FROM "notes" n JOIN t ON n."parentId" = t.id
      WHERE t."isDatabase" = false AND t.depth < 30
    )
    SELECT id, title, icon, "parentId", "isDatabase", pinned, true AS "inTree", position, "createdAt" FROM t
    UNION ALL
    SELECT id, title, icon, "parentId", "isDatabase", pinned, false AS "inTree", position, "createdAt" FROM "notes"
    WHERE "userId" = ${userId} AND pinned = true AND "parentId" IS NOT NULL AND id NOT IN (SELECT id FROM t)
    ORDER BY position ASC, "createdAt" ASC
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
