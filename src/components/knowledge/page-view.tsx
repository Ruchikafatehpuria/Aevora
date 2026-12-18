"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check, ChevronRight, CornerUpRight, ExternalLink, ImagePlus, Link2, Lock, LockOpen, MoreHorizontal, Search, SmilePlus, Star, StarOff, Tag, Trash2, X,
} from "lucide-react";
import { createNote, deleteNote, listMoveTargets, movePage, setRowProp, updateDatabase, updateNote, type NotePatch } from "@/lib/knowledge/actions";
import { COVERS, ICONS, coerceValue, type DbSchema, type RowProps } from "@/lib/knowledge/pages";
import { hostOf, normalizeTags } from "@/lib/knowledge/shared";
import { cn } from "@/lib/utils";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { PageIcon } from "@/components/shell/page-icon";
import { useDismiss } from "@/components/shell/use-dismiss";
import { FileTaskFinder } from "@/components/tasks/file-task-finder";
import { DatabaseView, ValueCell, type DbRow } from "./database-view";
import type { LinkedPage } from "./block-editor";

const BlockEditor = dynamic(() => import("./block-editor").then((m) => m.BlockEditor), {
  ssr: false,
  loading: () => (
    <div className="space-y-3 py-2">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  ),
});

export type PageData = {
  id: string;
  title: string;
  icon: string | null;
  cover: string | null;
  content: unknown[] | null;
  body: string;
  url: string | null;
  tags: string[];
  pinned: boolean;
  sensitive: boolean;
  isDatabase: boolean;
  dbSchema: DbSchema | null;
  props: RowProps;
  createdAt: string;
  updatedAt: string;
};

type Status = "saved" | "dirty" | "saving" | "error";

export function PageView({
  page,
  crumbs,
  parentDb,
  subPages,
  rows,
  descendants,
}: {
  page: PageData;
  crumbs: LinkedPage[];
  /** Set when this page is a row of a database. */
  parentDb: { id: string; schema: DbSchema } | null;
  /** Sub-pages, and pages this page links to. */
  subPages: (LinkedPage & { parentId: string | null })[];
  rows: DbRow[];
  descendants: number;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(page.title);
  const [icon, setIcon] = useState(page.icon);
  const [cover, setCover] = useState(page.cover);
  const [url, setUrl] = useState(page.url ?? "");
  const [showUrl, setShowUrl] = useState(!!page.url);
  const [tags, setTags] = useState(page.tags);
  const [tagDraft, setTagDraft] = useState("");
  const [pinned, setPinned] = useState(page.pinned);
  const [sensitive, setSensitive] = useState(page.sensitive);
  const [props, setProps] = useState(page.props);
  const [schema, setSchema] = useState(parentDb?.schema ?? null);
  const [body, setBody] = useState(page.body);
  const [linked, setLinked] = useState(subPages);
  const [status, setStatus] = useState<Status>("saved");
  const [error, setError] = useState<string | null>(null);
  const [iconOpen, setIconOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, startDelete] = useTransition();

  const pending = useRef<NotePatch>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = pending.current;
    if (!Object.keys(patch).length) return;
    pending.current = {};
    setStatus("saving");
    const res = await updateNote(page.id, patch);
    if (res.ok) {
      setError(null);
      setStatus(Object.keys(pending.current).length ? "dirty" : "saved");
    } else {
      // Keep the failed changes so the next edit retries them.
      pending.current = { ...patch, ...pending.current };
      setError(res.error);
      setStatus("error");
    }
  }, [page.id]);

  const queue = useCallback(
    (patch: NotePatch, immediate = false) => {
      pending.current = { ...pending.current, ...patch };
      setStatus("dirty");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), immediate ? 0 : 800);
    },
    [flush],
  );

  // Save anything left when leaving the page, and warn before closing the tab with unsaved changes.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.keys(pending.current).length) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      void flush();
    };
  }, [flush]);

  // Grow the title with its text.
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  const addTags = (raw: string) => {
    const next = normalizeTags([...tags, ...raw.split(/[,\s]+/)]);
    setTagDraft("");
    if (next.join() !== tags.join()) {
      setTags(next);
      queue({ tags: next }, true);
    }
  };
  const removeTag = (t: string) => {
    const next = tags.filter((x) => x !== t);
    setTags(next);
    queue({ tags: next }, true);
  };

  const createSubPage = async (database: boolean) => {
    await flush();
    const res = await createNote({ parentId: page.id, isDatabase: database });
    if (!res.ok) {
      setError(res.error);
      return null;
    }
    setLinked((l) => [...l, { id: res.id, title: database ? "Untitled database" : "", icon: null, isDatabase: database, parentId: page.id }]);
    return res.id;
  };

  const remove = () => {
    if (!confirmDelete) return setConfirmDelete(true);
    startDelete(async () => {
      pending.current = {};
      if (timer.current) clearTimeout(timer.current);
      await deleteNote(page.id);
      const up = crumbs[crumbs.length - 1];
      router.replace(up ? `/knowledge/${up.id}` : "/knowledge");
    });
  };

  // Sub-pages that the document doesn't already link to are listed under it.
  const contentText = useMemo(() => JSON.stringify(page.content ?? []), [page.content]);
  const [docText, setDocText] = useState(contentText);
  const unlinked = linked.filter((c) => c.parentId === page.id && !docText.includes(`"${c.id}"`));

  const statusText = { saved: "Saved", dirty: "Editing…", saving: "Saving…", error: "Not saved" }[status];

  return (
    <div className="-mx-4 -mt-8 sm:-mx-6">
      {/* Top bar: breadcrumb, save state, page menu */}
      <div className="flex h-11 items-center gap-1 px-3 text-sm sm:px-4">
        <nav className="flex min-w-0 items-center gap-0.5 text-ink-2" aria-label="Breadcrumb">
          <Link href="/knowledge" className="shrink-0 rounded px-1.5 py-0.5 hover:bg-surface-2 hover:text-ink">Pages</Link>
          {crumbs.map((c) => (
            <span key={c.id} className="flex min-w-0 items-center gap-0.5">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-3" />
              <Link href={`/knowledge/${c.id}`} className="flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-2 hover:text-ink">
                <PageIcon icon={c.icon} isDatabase={c.isDatabase} className="h-3.5 w-3.5 text-[13px]" />
                <span className="max-w-40 truncate">{c.title || "Untitled"}</span>
              </Link>
            </span>
          ))}
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-3" />
          <span className="flex min-w-0 items-center gap-1 px-1.5 text-ink">
            <PageIcon icon={icon} isDatabase={page.isDatabase} className="h-3.5 w-3.5 text-[13px]" />
            <span className="max-w-48 truncate">{title || "Untitled"}</span>
          </span>
        </nav>
        <span className={cn("ml-auto flex shrink-0 items-center gap-1 text-xs", status === "error" ? "text-danger" : "text-ink-3")} aria-live="polite">
          {status === "saved" && <Check className="h-3 w-3" aria-hidden />} {statusText}
        </span>
        {sensitive && <Lock className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-label="Private" />}
        <button
          type="button"
          onClick={() => {
            setPinned(!pinned);
            queue({ pinned: !pinned }, true);
          }}
          aria-pressed={pinned}
          title={pinned ? "Remove from Favorites" : "Add to Favorites"}
          className="rounded-md p-1.5 text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <Star className={cn("h-4 w-4", pinned && "fill-amber-400 text-amber-400")} />
        </button>
        <div className="relative">
          <button type="button" onClick={() => setMenuOpen(true)} className="rounded-md p-1.5 text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label="Page options" aria-expanded={menuOpen}>
            <MoreHorizontal className="h-4 w-4" />
          </button>
          <Menu open={menuOpen} onClose={() => { setMenuOpen(false); setConfirmDelete(false); }}>
            <MenuItem icon={pinned ? StarOff : Star} onClick={() => { setPinned(!pinned); queue({ pinned: !pinned }, true); setMenuOpen(false); }}>
              {pinned ? "Remove from Favorites" : "Add to Favorites"}
            </MenuItem>
            <MenuItem icon={sensitive ? LockOpen : Lock} onClick={() => { setSensitive(!sensitive); queue({ sensitive: !sensitive }, true); setMenuOpen(false); }}>
              {sensitive ? "Allow AI to read this page" : "Make private (never sent to AI)"}
            </MenuItem>
            <MenuItem icon={CornerUpRight} onClick={() => { setMenuOpen(false); setMoveOpen(true); }}>Move to…</MenuItem>
            {!showUrl && <MenuItem icon={Link2} onClick={() => { setShowUrl(true); setMenuOpen(false); }}>Add a web link</MenuItem>}
            <div className="my-1 border-t border-border" />
            <MenuItem icon={Trash2} danger onClick={remove}>
              {deleting ? "Deleting…" : confirmDelete ? (descendants ? `Delete this and ${descendants} page${descendants === 1 ? "" : "s"} inside?` : "Click again to delete") : "Delete"}
            </MenuItem>
            <p className="px-2 pb-1 pt-1.5 text-xs text-ink-3">
              Edited {new Date(page.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
            </p>
          </Menu>
        </div>
      </div>

      {/* Cover */}
      {cover && COVERS[cover] && (
        <div className="group relative h-40 w-full sm:h-52" style={{ background: COVERS[cover] }}>
          <div className="absolute bottom-2 right-3 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button type="button" onClick={() => { const keys = Object.keys(COVERS); const next = keys[(keys.indexOf(cover) + 1) % keys.length]!; setCover(next); queue({ cover: next }, true); }} className="rounded-md bg-surface/90 px-2 py-1 text-xs text-ink-2 shadow-card hover:text-ink">
              Change cover
            </button>
            <button type="button" onClick={() => { setCover(null); queue({ cover: null }, true); }} className="rounded-md bg-surface/90 px-2 py-1 text-xs text-ink-2 shadow-card hover:text-ink">
              Remove
            </button>
          </div>
        </div>
      )}

      <div className={cn("mx-auto px-6 pb-24 sm:px-12", page.isDatabase ? "max-w-6xl" : "max-w-[760px]")}>
        {/* Icon */}
        <div className={cn("relative", cover ? "-mt-10" : "mt-10")}>
          {icon && (
            <button type="button" onClick={() => setIconOpen(true)} className="rounded-lg p-1 text-[64px] leading-none hover:bg-surface-2" aria-label="Change icon">
              {icon}
            </button>
          )}
          <IconPicker
            open={iconOpen}
            onClose={() => setIconOpen(false)}
            onPick={(e) => { setIcon(e); queue({ icon: e }, true); setIconOpen(false); }}
          />
        </div>

        {/* Add icon / cover, shown on hover */}
        <div className="group/title">
          <div className="flex h-8 items-center gap-1 text-sm text-ink-3 opacity-0 transition-opacity focus-within:opacity-100 group-hover/title:opacity-100">
            {!icon && (
              <button type="button" onClick={() => { const e = ICONS[Math.floor(Math.random() * ICONS.length)]!; setIcon(e); queue({ icon: e }, true); }} className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-surface-2 hover:text-ink">
                <SmilePlus className="h-4 w-4" /> Add icon
              </button>
            )}
            {!cover && (
              <button type="button" onClick={() => { const keys = Object.keys(COVERS); const c = keys[Math.floor(Math.random() * keys.length)]!; setCover(c); queue({ cover: c }, true); }} className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-surface-2 hover:text-ink">
                <ImagePlus className="h-4 w-4" /> Add cover
              </button>
            )}
          </div>

          <textarea
            ref={titleRef}
            value={title}
            rows={1}
            onChange={(e) => {
              const v = e.target.value.replace(/\n/g, "");
              setTitle(v);
              queue({ title: v });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                (document.querySelector(".syncly-editor [contenteditable=true]") as HTMLElement | null)?.focus();
              }
            }}
            onBlur={() => void flush()}
            autoFocus={!page.title && !page.body}
            maxLength={300}
            placeholder={page.isDatabase ? "Untitled database" : "Untitled"}
            aria-label="Title"
            className="block w-full resize-none overflow-hidden bg-transparent font-display text-[32px] font-bold leading-tight tracking-tight text-ink placeholder:text-border-strong focus:outline-none sm:text-[40px]"
          />
        </div>

        {/* Properties */}
        <div className="mt-3 space-y-0.5 text-sm">
          {parentDb && schema && schema.props.map((p) => (
            <div key={p.id} className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-2">
              <span className="truncate px-1.5 text-ink-3">{p.name}</span>
              <ValueCell
                prop={p}
                value={props[p.id] ?? null}
                onChange={async (v, np) => {
                  const val = coerceValue(np ?? p, v);
                  setProps((x) => ({ ...x, [p.id]: val }));
                  const res = await setRowProp(page.id, p.id, val);
                  if (!res.ok) setError(res.error);
                }}
                onAddOption={async (o) => {
                  const next = { ...schema, props: schema.props.map((x) => (x.id === p.id ? { ...x, options: [...(x.options ?? []), o] } : x)) };
                  setSchema(next);
                  await updateDatabase(parentDb.id, next);
                }}
              />
            </div>
          ))}

          {showUrl && (
            <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-2">
              <span className="flex items-center gap-1.5 px-1.5 text-ink-3"><Link2 className="h-3.5 w-3.5" /> Web link</span>
              <div className="flex min-w-0 items-center gap-1">
                <input
                  value={url}
                  onChange={(e) => { setUrl(e.target.value); queue({ url: e.target.value || null }); }}
                  onBlur={() => void flush()}
                  inputMode="url"
                  placeholder="https://…"
                  aria-label="Web link"
                  maxLength={2000}
                  className="h-8 min-w-0 flex-1 rounded bg-transparent px-1.5 text-primary placeholder:text-ink-3 focus:bg-surface-2 focus:outline-none"
                />
                {page.url && url === page.url && (
                  <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs text-ink-3 hover:bg-surface-2 hover:text-ink">
                    {hostOf(url)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-2">
            <span className="flex items-center gap-1.5 px-1.5 text-ink-3"><Tag className="h-3.5 w-3.5" /> Tags</span>
            <div className="flex min-h-8 flex-wrap items-center gap-1.5 px-1.5">
              {tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-ink-2">
                  #{t}
                  <button type="button" onClick={() => removeTag(t)} aria-label={`Remove tag ${t}`} className="text-ink-3 hover:text-ink"><X className="h-3 w-3" /></button>
                </span>
              ))}
              {tags.length < 10 && (
                <input
                  value={tagDraft}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (/[,\s]$/.test(v)) addTags(v);
                    else setTagDraft(v);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTags(tagDraft);
                    } else if (e.key === "Backspace" && !tagDraft && tags.length) removeTag(tags[tags.length - 1]!);
                  }}
                  onBlur={() => tagDraft.trim() && addTags(tagDraft)}
                  placeholder={tags.length ? "Add" : "Empty"}
                  aria-label="Add tag"
                  maxLength={40}
                  className="min-w-16 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-3 focus:outline-none"
                />
              )}
            </div>
          </div>
        </div>

        {error && <Alert tone="error" className="mt-3">{error}</Alert>}

        <div className="mt-4 border-t border-border pt-4">
          {page.isDatabase && page.dbSchema ? (
            <DatabaseView dbId={page.id} schema={page.dbSchema} rows={rows} />
          ) : (
            <BlockEditor
              content={page.content}
              markdown={page.body}
              pages={linked}
              editable
              onCreatePage={createSubPage}
              onChange={(content, markdown) => {
                setBody(markdown);
                setDocText(JSON.stringify(content));
                queue({ content, body: markdown });
              }}
            />
          )}
        </div>

        {unlinked.length > 0 && !page.isDatabase && (
          <div className="mt-8">
            <p className="mb-1 px-1 text-xs font-medium text-ink-3">Pages inside</p>
            <ul>
              {unlinked.map((c) => (
                <li key={c.id}>
                  <Link href={`/knowledge/${c.id}`} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm font-medium text-ink hover:bg-surface-2">
                    <PageIcon icon={c.icon} isDatabase={c.isDatabase} className="h-[18px] w-[18px] text-[16px]" />
                    <span className={cn("underline decoration-border-strong underline-offset-4", !c.title && "text-ink-3")}>{c.title || "Untitled"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-10 flex flex-wrap items-center gap-3 text-xs text-ink-3">
          {!sensitive && !page.isDatabase && body.trim().length > 20 && <FileTaskFinder noteId={page.id} fileName={title || "Untitled"} />}
          <span className="ml-auto">
            {sensitive ? "Private: never shared with AI · " : ""}Created <span suppressHydrationWarning>{new Date(page.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
          </span>
        </div>
      </div>

      <MoveModal open={moveOpen} onClose={() => setMoveOpen(false)} pageId={page.id} onMoved={() => router.refresh()} />
    </div>
  );
}

function Menu({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, onClose);
  if (!open) return null;
  return (
    <div ref={ref} role="menu" className="absolute right-0 top-full z-40 mt-1 w-64 rounded-lg border border-border bg-surface p-1 text-sm shadow-pop">
      {children}
    </div>
  );
}

function MenuItem({ icon: Icon, onClick, children, danger }: { icon: React.ComponentType<{ className?: string }>; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left", danger ? "text-danger hover:bg-danger-soft" : "text-ink hover:bg-surface-2")}>
      <Icon className="h-4 w-4 shrink-0 opacity-70" /> {children}
    </button>
  );
}

function IconPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (icon: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState("");
  useDismiss(ref, open, onClose);
  if (!open) return null;
  return (
    <div ref={ref} className="absolute left-0 top-full z-40 mt-1 w-80 rounded-lg border border-border bg-surface p-2 shadow-pop">
      <div className="mb-2 flex items-center gap-2">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && custom.trim() && onPick([...custom.trim()].slice(0, 2).join(""))}
          placeholder="Type or paste any emoji"
          aria-label="Custom emoji"
          className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface-2 px-2 text-sm text-ink focus:outline-none"
        />
        <button type="button" onClick={() => onPick(null)} className="rounded-md px-2 py-1 text-xs text-ink-3 hover:bg-surface-2 hover:text-ink">Remove</button>
      </div>
      <div className="grid grid-cols-8 gap-0.5">
        {ICONS.map((e) => (
          <button key={e} type="button" onClick={() => onPick(e)} className="rounded-md p-1 text-xl hover:bg-surface-2" aria-label={`Use ${e}`}>{e}</button>
        ))}
      </div>
    </div>
  );
}

type Target = { id: string; title: string; icon: string | null; isDatabase: boolean; parentId: string | null };

function MoveModal({ open, onClose, pageId, onMoved }: { open: boolean; onClose: () => void; pageId: string; onMoved: () => void }) {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    setQ("");
    setError(null);
    setTargets(null);
    void listMoveTargets().then((r) => (r.ok ? setTargets(r.pages) : setError(r.error)));
  }, [open]);

  // A page can't move into itself or anything inside it.
  const blocked = useMemo(() => {
    const out = new Set([pageId]);
    let grew = true;
    while (grew && targets) {
      grew = false;
      for (const t of targets) if (t.parentId && out.has(t.parentId) && !out.has(t.id)) { out.add(t.id); grew = true; }
    }
    return out;
  }, [targets, pageId]);

  const move = (parentId: string | null) =>
    start(async () => {
      const res = await movePage(pageId, parentId);
      if (!res.ok) return setError(res.error);
      onClose();
      onMoved();
    });

  const shown = (targets ?? []).filter((t) => !blocked.has(t.id) && (t.title || "Untitled").toLowerCase().includes(q.trim().toLowerCase())).slice(0, 100);

  return (
    <Modal open={open} onClose={onClose} title="Move page to…">
      <div className="space-y-2">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="Search pages" className="h-9 w-full rounded-md border border-border bg-surface-2 pl-8 pr-2 text-sm text-ink focus:outline-none" />
        </div>
        <ul className="max-h-80 overflow-y-auto">
          <li>
            <button type="button" disabled={pending} onClick={() => move(null)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-ink hover:bg-surface-2">
              <CornerUpRight className="h-4 w-4 text-ink-3" /> Top level (no parent)
            </button>
          </li>
          {targets === null && !error && <li className="px-2 py-3 text-sm text-ink-3">Loading pages…</li>}
          {shown.map((t) => (
            <li key={t.id}>
              <button type="button" disabled={pending} onClick={() => move(t.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-ink hover:bg-surface-2">
                <PageIcon icon={t.icon} isDatabase={t.isDatabase} className="h-4 w-4 text-[14px]" />
                <span className={cn("truncate", !t.title && "text-ink-3")}>{t.title || "Untitled"}</span>
                {t.isDatabase && <span className="ml-auto text-xs text-ink-3">becomes a row</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
