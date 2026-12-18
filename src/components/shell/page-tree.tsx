"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { createNote } from "@/lib/knowledge/actions";
import type { TreePage } from "@/lib/knowledge/tree";
import { cn } from "@/lib/utils";
import { PageIcon } from "./page-icon";

const OPEN_KEY = "syncly:open-pages";

export function PageTree({ pages }: { pages: TreePage[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  const byParent = useMemo(() => {
    const tree = pages.filter((p) => p.inTree);
    const ids = new Set(tree.map((p) => p.id));
    const m = new Map<string | null, TreePage[]>();
    for (const p of tree) {
      // A page whose parent isn't listed (e.g. a link) shows at the top level.
      const key = p.parentId && ids.has(p.parentId) ? p.parentId : null;
      m.set(key, [...(m.get(key) ?? []), p]);
    }
    return m;
  }, [pages]);

  const activeId = pathname.startsWith("/knowledge/") ? pathname.split("/")[2] : null;

  // Which pages are expanded is remembered on this device. Saving waits until the saved set has loaded.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const saved: string[] = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
      setOpen((prev) => new Set([...saved, ...prev]));
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...open].slice(-300)));
    } catch {}
  }, [open, loaded]);

  // Reveal the open page in the tree.
  useEffect(() => {
    if (!activeId) return;
    const parentOf = new Map(pages.map((p) => [p.id, p.parentId]));
    const chain: string[] = [];
    for (let cur = parentOf.get(activeId) ?? null; cur; cur = parentOf.get(cur) ?? null) chain.push(cur);
    if (chain.length) setOpen((prev) => (chain.every((id) => prev.has(id)) ? prev : new Set([...prev, ...chain])));
  }, [activeId, pages]);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const add = (parentId: string | null) => {
    setBusy(parentId ?? "root");
    start(async () => {
      const res = await createNote({ parentId });
      setBusy(null);
      if (res.ok) {
        if (parentId) setOpen((prev) => new Set([...prev, parentId]));
        router.push(`/knowledge/${res.id}`);
      }
    });
  };

  const favorites = pages.filter((p) => p.pinned);

  const row = (p: TreePage, depth: number, inFavorites = false): React.ReactNode => {
    const kids = inFavorites ? [] : (byParent.get(p.id) ?? []);
    const isOpen = open.has(p.id);
    const active = activeId === p.id;
    return (
      <li key={p.id}>
        <div
          className={cn("group flex h-7 items-center gap-0.5 rounded-md pr-1 text-sm", active ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}
          style={{ paddingLeft: 4 + depth * 14 }}
        >
          {p.isDatabase || inFavorites ? (
            <span className="w-5 shrink-0" />
          ) : (
            <button
              type="button"
              onClick={() => toggle(p.id)}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-border"
              aria-label={isOpen ? `Collapse ${p.title || "Untitled"}` : `Expand ${p.title || "Untitled"}`}
              aria-expanded={isOpen}
            >
              <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", isOpen && "rotate-90")} />
            </button>
          )}
          <Link href={`/knowledge/${p.id}`} aria-current={active ? "page" : undefined} className="flex min-w-0 flex-1 items-center gap-1.5 py-1">
            <PageIcon icon={p.icon} isDatabase={p.isDatabase} className="h-4 w-4 text-[14px]" />
            <span className={cn("truncate", !p.title && "text-ink-3")}>{p.title || "Untitled"}</span>
          </Link>
          {!p.isDatabase && !inFavorites && (
            <button
              type="button"
              onClick={() => add(p.id)}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-3 opacity-0 hover:bg-border hover:text-ink focus:opacity-100 group-hover:opacity-100"
              aria-label={`Add a page inside ${p.title || "Untitled"}`}
              title="Add a page inside"
            >
              {busy === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
        {!inFavorites && !p.isDatabase && isOpen && (
          kids.length ? (
            <ul>{kids.map((k) => row(k, depth + 1))}</ul>
          ) : (
            <p className="py-1 text-xs text-ink-3" style={{ paddingLeft: 30 + (depth + 1) * 14 }}>No pages inside</p>
          )
        )}
      </li>
    );
  };

  const roots = byParent.get(null) ?? [];

  return (
    <>
      {favorites.length > 0 && (
        <div className="mb-4">
          <p className="mb-1 px-2 text-xs font-medium text-ink-3">Favorites</p>
          <ul>{favorites.slice(0, 20).map((p) => row(p, 0, true))}</ul>
        </div>
      )}
      <div className="mb-4">
        <div className="group mb-1 flex items-center px-2">
          <Link href="/knowledge" className="text-xs font-medium text-ink-3 hover:text-ink">Pages</Link>
          <button
            type="button"
            onClick={() => add(null)}
            className="ml-auto flex h-5 w-5 items-center justify-center rounded text-ink-3 hover:bg-surface-2 hover:text-ink"
            aria-label="New page"
            title="New page"
          >
            {busy === "root" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          </button>
        </div>
        {roots.length ? (
          <ul>{roots.map((p) => row(p, 0))}</ul>
        ) : (
          <button type="button" onClick={() => add(null)} className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-sm text-ink-3 hover:bg-surface-2 hover:text-ink">
            <Plus className="h-4 w-4" /> Add a page
          </button>
        )}
      </div>
    </>
  );
}
