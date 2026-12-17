"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Archive, BellRing, CalendarPlus, CheckCircle2, CircleDollarSign, ExternalLink, Eye, EyeOff, FileText, Info, Link2, ListTodo, Loader2, MessageCircle,
  RefreshCw, Undo2, Upload, UserRound, Workflow, X, type LucideIcon,
} from "lucide-react";
import { addInsight, dismissAll, dismissInsight, scanNow, setWatched } from "@/lib/whatsapp/actions";
import { cn } from "@/lib/utils";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";

export type GroupItem = {
  id: string;
  name: string;
  watched: boolean;
  scanning: boolean;
  lastScanAt: string | null;
  lastScanNote: string | null;
  processedUntil: string | null;
  imports: number;
  latestArchiveId: string | null;
  lastMessageAt: string | null;
  newCount: number;
};

export type InsightItem = {
  id: string;
  groupId: string;
  group: string;
  kind: string;
  title: string;
  detail: string | null;
  date: string | null;
  time: string | null;
  url: string | null;
  sender: string | null;
  evidence: string | null;
  messageAt: string | null;
  status: string;
  href: string | null;
};

const KIND: Record<string, { label: string; icon: LucideIcon; tone: string }> = {
  task: { label: "Deadline", icon: ListTodo, tone: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200" },
  event: { label: "Event", icon: CalendarPlus, tone: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200" },
  info: { label: "Announcement", icon: Info, tone: "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200" },
  link: { label: "Link", icon: Link2, tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200" },
  money: { label: "Money", icon: CircleDollarSign, tone: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200" },
  contact: { label: "Contact", icon: UserRound, tone: "bg-stone-200/70 text-stone-700 dark:bg-stone-500/25 dark:text-stone-200" },
};

const fmtDate = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
};
// Chat times are stored as written in the export (no timezone), so show them as-is.
const fmtWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { timeZone: "UTC", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function WhatsAppView({ groups, items, groupId, show, aiReady }: { groups: GroupItem[]; items: InsightItem[]; groupId: string | null; show: "new" | "added" | "dismissed"; aiReady: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const s = p.toString();
    return s ? `${pathname}?${s}` : pathname;
  };

  // While a group is being read in the background, check back every few seconds.
  const anyScanning = groups.some((g) => g.scanning);
  useEffect(() => {
    if (!anyScanning) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [anyScanning, router]);

  const act = (key: string, fn: () => Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, after?: (r: Record<string, unknown>) => void) => {
    setBusy(key);
    setError(null);
    setMessage(null);
    start(async () => {
      const res = await fn();
      setBusy(null);
      if (!res.ok) setError(res.error ?? "Something went wrong");
      else after?.(res);
      router.refresh();
    });
  };

  const watched = groups.filter((g) => g.watched);
  const selected = groups.find((g) => g.id === groupId);

  if (!groups.length) {
    return (
      <Card>
        <EmptyState
          icon={MessageCircle}
          title="Add your first WhatsApp group"
          description="Open the group in WhatsApp → ⋮ (or the group name on iPhone) → More → Export chat → Without media, then share it to Syncly or upload the file here. Then switch on Watch."
          action={<Link href="/locker/upload" className={buttonClass()}><Upload className="h-4 w-4" /> Import a chat export</Link>}
        />
        <HowItWorks />
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="space-y-3">
        {!aiReady && <Alert tone="error">No AI provider is configured on the server, so groups can&apos;t be read yet.</Alert>}
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-ink-3">{watched.length} of {groups.length} chats watched</p>
          <Link href="/locker/upload" className="flex items-center gap-1 text-xs text-primary hover:underline"><Upload className="h-3.5 w-3.5" /> Import a new export</Link>
        </div>
        <ul className="space-y-2">
          <li>
            <Link href={href({ group: null })} className={cn("flex items-center justify-between rounded-lg px-3 py-2 text-sm", !groupId ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2")}>
              All watched groups
              <span className="text-xs text-ink-3">{groups.reduce((n, g) => n + g.newCount, 0) || ""}</span>
            </Link>
          </li>
          {groups.map((g) => (
            <li key={g.id} className={cn("rounded-lg border p-3", groupId === g.id ? "border-primary/40 bg-primary-soft/40" : "border-border bg-surface")}>
              <div className="flex items-start gap-2">
                <Link href={href({ group: g.id })} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{g.name}</p>
                  <p className="text-xs text-ink-3">
                    {g.imports} import{g.imports === 1 ? "" : "s"}{g.lastMessageAt ? ` · latest message ${new Date(g.lastMessageAt).toLocaleDateString(undefined, { timeZone: "UTC", day: "numeric", month: "short" })}` : ""}
                  </p>
                </Link>
                {g.newCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-medium text-primary-ink">{g.newCount}</span>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => act(`w${g.id}`, () => setWatched(g.id, !g.watched))}
                  aria-pressed={g.watched}
                  className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium", g.watched ? "bg-primary text-primary-ink" : "border border-border text-ink-2 hover:bg-surface-2")}
                >
                  {busy === `w${g.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : g.watched ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {g.watched ? "Watching" : "Watch"}
                </button>
                {g.watched && (
                  <button
                    type="button"
                    disabled={g.scanning || !!busy || !aiReady}
                    onClick={() => act(`s${g.id}`, () => scanNow(g.id), (r) => setMessage(String(r.note ?? "")))}
                    className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-ink-2 hover:bg-surface-2 disabled:opacity-50"
                  >
                    {g.scanning || busy === `s${g.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                    {g.scanning || busy === `s${g.id}` ? "Reading…" : "Read new messages"}
                  </button>
                )}
                {g.latestArchiveId && (
                  <Link href={`/locker/chats/${g.latestArchiveId}`} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-3 hover:bg-surface-2 hover:text-ink">
                    <Archive className="h-3.5 w-3.5" /> Messages
                  </Link>
                )}
              </div>
              {g.watched && (g.lastScanNote || g.processedUntil) && (
                <p className="mt-1.5 text-xs text-ink-3">
                  {g.lastScanNote}
                  {g.processedUntil && <> Read up to {fmtWhen(g.processedUntil)}.</>}
                </p>
              )}
            </li>
          ))}
        </ul>
        <HowItWorks compact />
      </aside>

      <section className="min-w-0 space-y-3" aria-label="Found in your groups">
        <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
          {(["new", "added", "dismissed"] as const).map((s) => (
            <Link key={s} href={href({ show: s === "new" ? null : s })} aria-current={show === s ? "page" : undefined} className={cn("rounded-md px-2.5 py-1 text-sm", show === s ? "bg-surface-2 font-medium text-ink" : "text-ink-3 hover:bg-surface-2 hover:text-ink")}>
              {s === "new" ? "To review" : s === "added" ? "Added" : "Dismissed"}
            </Link>
          ))}
          <span className="ml-2 truncate text-sm text-ink-3">{selected ? `in ${selected.name}` : "in all groups"}</span>
          {show === "new" && items.length > 1 && (
            <button type="button" onClick={() => act("all", () => dismissAll(groupId))} className="ml-auto text-xs text-ink-3 hover:text-ink">
              Dismiss all
            </button>
          )}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        {message && <Alert tone="success">{message}</Alert>}

        {items.length === 0 ? (
          <Card>
            <EmptyState
              icon={show === "new" ? CheckCircle2 : FileText}
              title={show === "new" ? (watched.length ? "You're all caught up" : "Watch a group to start") : "Nothing here yet"}
              description={
                show === "new"
                  ? watched.length
                    ? "When you import a newer export of a watched group, its new messages are read and anything useful shows up here."
                    : "Switch on Watch for the groups you care about. Syncly reads their last 30 days first, then only new messages each time you import."
                  : "Items you add or dismiss are kept here."
              }
            />
          </Card>
        ) : (
          <ul className="space-y-2">
            {items.map((i) => {
              const k = KIND[i.kind] ?? KIND.info!;
              const Icon = k.icon;
              return (
                <li key={i.id} className="rounded-lg border border-border bg-surface p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium", k.tone)}><Icon className="h-3.5 w-3.5" /> {k.label}</span>
                    {i.date && <span className="text-xs font-medium text-ink">{fmtDate(i.date)}{i.time ? `, ${i.time}` : ""}</span>}
                    <span className="ml-auto truncate text-xs text-ink-3">{i.sender ? `${i.sender} · ` : ""}{i.group}</span>
                  </div>
                  <p className="mt-1.5 font-medium text-ink">{i.title}</p>
                  {i.detail && <p className="mt-0.5 text-sm text-ink-2">{i.detail}</p>}
                  {i.url && (
                    <a href={i.url} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-sm text-primary hover:underline">
                      <span className="truncate">{i.url}</span> <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  )}
                  {i.evidence && <p className="mt-1 border-l-2 border-border pl-2 text-xs italic text-ink-3">“{i.evidence}”{i.messageAt ? ` · ${fmtWhen(i.messageAt)}` : ""}</p>}
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {i.status === "NEW" ? (
                      <>
                        <Button size="sm" variant={i.kind === "task" || i.kind === "money" ? "primary" : "secondary"} loading={busy === `t${i.id}`} onClick={() => act(`t${i.id}`, () => addInsight(i.id, "task"))}>
                          <ListTodo className="h-4 w-4" /> Add task
                        </Button>
                        {i.date && (
                          <Button size="sm" variant={i.kind === "event" ? "primary" : "secondary"} loading={busy === `e${i.id}`} onClick={() => act(`e${i.id}`, () => addInsight(i.id, "event"))}>
                            <CalendarPlus className="h-4 w-4" /> Add to calendar
                          </Button>
                        )}
                        <Button size="sm" variant={i.kind === "link" || i.kind === "info" || i.kind === "contact" ? "primary" : "secondary"} loading={busy === `p${i.id}`} onClick={() => act(`p${i.id}`, () => addInsight(i.id, "page"))}>
                          <FileText className="h-4 w-4" /> Save to Knowledge
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => act(`d${i.id}`, () => dismissInsight(i.id))}>
                          <X className="h-4 w-4" /> Dismiss
                        </Button>
                      </>
                    ) : i.status === "ADDED" ? (
                      i.href && <Link href={i.href} className={buttonClass("secondary", "sm")}><CheckCircle2 className="h-4 w-4 text-success" /> Added · Open</Link>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => act(`r${i.id}`, () => dismissInsight(i.id, false))}><Undo2 className="h-4 w-4" /> Restore</Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function HowItWorks({ compact }: { compact?: boolean }) {
  return (
    <div className={cn("space-y-2 text-xs text-ink-2", compact ? "rounded-lg bg-surface-2/60 p-3" : "border-t border-border p-5")}>
      <p className="font-medium text-ink">How it works</p>
      <ol className="list-decimal space-y-1 pl-4">
        <li>In WhatsApp, open the group → ⋮ / group name → <b>Export chat</b> → <b>Without media</b>, and share it to Syncly (or upload it).</li>
        <li>Switch on <b>Watch</b>. AI reads the last 30 days first.</li>
        <li>Export again whenever you like: only messages Syncly hasn&apos;t seen are read.</li>
        <li>Review what it found, or let an <Link href="/automation" className="text-primary hover:underline"><Workflow className="inline h-3 w-3" /> automation</Link> add deadlines and events for you.</li>
      </ol>
      <p className="flex items-start gap-1.5 text-ink-3">
        <BellRing className="mt-0.5 h-3 w-3 shrink-0" /> WhatsApp doesn&apos;t let any app read your chats directly, so Syncly only sees the exports you share. Your account stays safe.
      </p>
    </div>
  );
}
