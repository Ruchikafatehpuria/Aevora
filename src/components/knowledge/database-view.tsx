"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar, CheckSquare, ChevronDown, CircleDot, Columns3, Hash, Link2, List, Loader2, Maximize2, Plus, Table2, Trash2, Type, X,
  type LucideIcon,
} from "lucide-react";
import { createNote, deleteNote, setRowProp, updateDatabase, updateNote } from "@/lib/knowledge/actions";
import {
  COLORS, PROP_TYPES, coerceValue, convertValue, newId, optionClass, propTypeLabel,
  type DbProp, type DbSchema, type OptionColor, type PropType, type PropValue, type RowProps, type SelectOption,
} from "@/lib/knowledge/pages";
import { normalizeUrl } from "@/lib/knowledge/shared";
import { cn } from "@/lib/utils";
import { Alert } from "@/components/ui/feedback";
import { PageIcon } from "@/components/shell/page-icon";
import { useDismiss } from "@/components/shell/use-dismiss";

export type DbRow = { id: string; title: string; icon: string | null; props: RowProps };

const typeIcon: Record<PropType, LucideIcon> = { text: Type, number: Hash, select: List, status: CircleDot, date: Calendar, checkbox: CheckSquare, url: Link2 };

function Popover({ open, onClose, children, className }: { open: boolean; onClose: () => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, onClose);
  if (!open) return null;
  return (
    <div ref={ref} className={cn("absolute left-0 top-full z-30 mt-1 w-64 rounded-lg border border-border bg-surface p-1.5 text-sm shadow-pop", className)}>
      {children}
    </div>
  );
}

function OptionPill({ option }: { option: SelectOption }) {
  return <span className={cn("inline-flex max-w-full items-center truncate rounded px-1.5 py-0.5 text-xs", optionClass[option.color])}>{option.name}</span>;
}

export function DatabaseView({ dbId, schema: initialSchema, rows: initialRows }: { dbId: string; schema: DbSchema; rows: DbRow[] }) {
  const router = useRouter();
  const [schema, setSchema] = useState(initialSchema);
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState<string | null>(null);
  const [adding, startAdd] = useTransition();
  const [newProp, setNewProp] = useState(false);

  const saveSchema = async (next: DbSchema) => {
    const prev = schema;
    const prevRows = rows;
    setSchema(next);
    // Same conversion the server does: values follow a property's new type and options.
    if (JSON.stringify(prev.props) !== JSON.stringify(next.props)) {
      setRows((rs) =>
        rs.map((r) => {
          const props: RowProps = {};
          for (const p of next.props) {
            const was = prev.props.find((q) => q.id === p.id);
            if (was) props[p.id] = convertValue(was, p, r.props[p.id]);
          }
          return { ...r, props };
        }),
      );
    }
    const res = await updateDatabase(dbId, next);
    if (!res.ok) {
      setSchema(prev);
      setRows(prevRows);
      setError(res.error);
    } else setError(null);
  };

  const setValue = async (rowId: string, prop: DbProp, value: unknown) => {
    const v = coerceValue(prop, value);
    setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, props: { ...r.props, [prop.id]: v } } : r)));
    const res = await setRowProp(rowId, prop.id, v);
    if (!res.ok) setError(res.error);
  };

  const setTitle = async (rowId: string, title: string) => {
    setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, title } : r)));
    const res = await updateNote(rowId, { title });
    if (!res.ok) setError(res.error);
  };

  const addRow = (preset: RowProps = {}, open = false) =>
    startAdd(async () => {
      const res = await createNote({ parentId: dbId, props: preset });
      if (!res.ok) return setError(res.error);
      if (open) return router.push(`/knowledge/${res.id}`);
      const props: RowProps = { ...preset };
      for (const p of schema.props) if (!(p.id in props) && p.type === "status" && p.options?.length) props[p.id] = p.options[0]!.id;
      setRows((rs) => [...rs, { id: res.id, title: "", icon: null, props }]);
    });

  // Deleting takes two clicks: the row's page, and everything inside it, goes too.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(null), 3000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  const removeRow = async (rowId: string) => {
    setRows((rs) => rs.filter((r) => r.id !== rowId));
    await deleteNote(rowId);
  };

  const groupProp = schema.props.find((p) => p.id === schema.groupBy && (p.type === "select" || p.type === "status"))
    ?? schema.props.find((p) => p.type === "select" || p.type === "status");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
        {(["table", "board"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => saveSchema({ ...schema, view: v })}
            aria-pressed={schema.view === v}
            className={cn("flex items-center gap-1.5 rounded-md px-2 py-1 text-sm", schema.view === v ? "bg-surface-2 font-medium text-ink" : "text-ink-3 hover:bg-surface-2 hover:text-ink")}
          >
            {v === "table" ? <Table2 className="h-4 w-4" /> : <Columns3 className="h-4 w-4" />} {v === "table" ? "Table" : "Board"}
          </button>
        ))}
        {schema.view === "board" && (
          <label className="ml-2 flex items-center gap-1.5 text-xs text-ink-3">
            Group by
            <select
              value={groupProp?.id ?? ""}
              onChange={(e) => saveSchema({ ...schema, groupBy: e.target.value || null })}
              className="rounded-md border border-border bg-surface px-1.5 py-1 text-xs text-ink"
            >
              {schema.props.filter((p) => p.type === "select" || p.type === "status").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              {!groupProp && <option value="">Add a select or status property</option>}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => addRow({}, true)}
          disabled={adding}
          className="ml-auto flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-primary-ink hover:bg-primary-hover disabled:opacity-60"
        >
          {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} New
        </button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}

      {schema.view === "table" ? (
        <div className="overflow-x-auto pb-24">
          <table className="w-full min-w-[600px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-ink-3">
                <th className="w-[38%] min-w-48 px-2 py-1.5 font-normal">
                  <span className="flex items-center gap-1.5"><Type className="h-3.5 w-3.5" /> Name</span>
                </th>
                {schema.props.map((p) => (
                  <th key={p.id} className="min-w-36 border-l border-border font-normal">
                    <PropertyHeader prop={p} schema={schema} onSave={saveSchema} />
                  </th>
                ))}
                <th className="w-10 border-l border-border font-normal">
                  <div className="relative">
                    <button type="button" onClick={() => setNewProp(true)} className="flex h-8 w-10 items-center justify-center text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Add a property" title="Add a property">
                      <Plus className="h-4 w-4" />
                    </button>
                    <Popover open={newProp} onClose={() => setNewProp(false)} className="left-auto right-0">
                      <p className="px-2 pb-1 pt-0.5 text-xs text-ink-3">Property type</p>
                      {PROP_TYPES.map((t) => {
                        const Icon = typeIcon[t];
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              setNewProp(false);
                              const prop: DbProp = { id: newId(), name: propTypeLabel[t], type: t, ...(t === "select" || t === "status" ? { options: [] } : {}) };
                              void saveSchema({ ...schema, props: [...schema.props, prop] });
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-ink hover:bg-surface-2"
                          >
                            <Icon className="h-4 w-4 text-ink-3" /> {propTypeLabel[t]}
                          </button>
                        );
                      })}
                    </Popover>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="group border-b border-border hover:bg-surface-2/40">
                  <td className="px-1 py-0.5">
                    <div className="flex items-center gap-1">
                      <PageIcon icon={r.icon} className="ml-1 h-4 w-4 text-[14px]" />
                      <TextCell value={r.title} placeholder="Untitled" onSave={(v) => setTitle(r.id, v)} className="font-medium" />
                      <Link href={`/knowledge/${r.id}`} className="flex shrink-0 items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-ink-2 opacity-0 hover:text-ink focus:opacity-100 group-hover:opacity-100">
                        <Maximize2 className="h-3 w-3" /> Open
                      </Link>
                      {confirmDelete === r.id ? (
                        <button type="button" onClick={() => removeRow(r.id)} className="shrink-0 rounded bg-danger px-1.5 py-0.5 text-xs font-medium text-white" aria-label={`Confirm deleting ${r.title || "Untitled"}`}>
                          Delete?
                        </button>
                      ) : (
                        <button type="button" onClick={() => setConfirmDelete(r.id)} className="shrink-0 rounded p-1 text-ink-3 opacity-0 hover:bg-surface-2 hover:text-danger focus:opacity-100 group-hover:opacity-100" aria-label={`Delete ${r.title || "Untitled"}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                  {schema.props.map((p) => (
                    <td key={p.id} className="border-l border-border px-1 py-0.5 align-middle">
                      <ValueCell prop={p} value={r.props[p.id] ?? null} onChange={(v, np) => setValue(r.id, np ?? p, v)} onAddOption={(o) => saveSchema(withOption(schema, p.id, o))} />
                    </td>
                  ))}
                  <td className="border-l border-border" />
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" onClick={() => addRow()} disabled={adding} className="flex w-full items-center gap-1.5 px-2 py-1.5 text-sm text-ink-3 hover:bg-surface-2 hover:text-ink">
            <Plus className="h-4 w-4" /> New row
          </button>
        </div>
      ) : groupProp ? (
        <Board rows={rows} prop={groupProp} schema={schema} onMove={(rowId, v) => setValue(rowId, groupProp, v)} onAdd={(v) => addRow({ [groupProp.id]: v })} adding={adding} />
      ) : (
        <p className="py-10 text-center text-sm text-ink-3">A board groups rows by a Select or Status property. Add one from the table view.</p>
      )}
    </div>
  );
}

function withOption(schema: DbSchema, propId: string, option: SelectOption): DbSchema {
  return { ...schema, props: schema.props.map((p) => (p.id === propId ? { ...p, options: [...(p.options ?? []), option] } : p)) };
}

function Board({ rows, prop, schema, onMove, onAdd, adding }: { rows: DbRow[]; prop: DbProp; schema: DbSchema; onMove: (rowId: string, v: string | null) => void; onAdd: (v: string | null) => void; adding: boolean }) {
  const [over, setOver] = useState<string | null>(null);
  const columns: { key: string; option: SelectOption | null }[] = [
    ...(prop.options ?? []).map((o) => ({ key: o.id, option: o })),
    { key: "__none", option: null },
  ];
  const others = schema.props.filter((p) => p.id !== prop.id);
  return (
    <div className="flex gap-3 overflow-x-auto pb-6">
      {columns.map(({ key, option }) => {
        const items = rows.filter((r) => (option ? r.props[prop.id] === option.id : !prop.options?.some((o) => o.id === r.props[prop.id])));
        if (!option && !items.length && prop.type === "status") return null;
        return (
          <div
            key={key}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(key);
            }}
            onDragLeave={() => setOver((o) => (o === key ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = e.dataTransfer.getData("text/x-row");
              if (id) onMove(id, option?.id ?? null);
            }}
            className={cn("w-64 shrink-0 rounded-lg p-1.5 transition-colors", over === key ? "bg-primary-soft" : "bg-surface-2/50")}
          >
            <div className="flex items-center gap-2 px-1 pb-2 pt-1">
              {option ? <OptionPill option={option} /> : <span className="text-xs text-ink-3">No {prop.name}</span>}
              <span className="text-xs text-ink-3">{items.length}</span>
            </div>
            <ul className="space-y-1.5">
              {items.map((r) => (
                <li key={r.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/x-row", r.id)}>
                  <Link href={`/knowledge/${r.id}`} className="block rounded-md border border-border bg-surface p-2 shadow-card hover:bg-surface-2/60">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                      {r.icon && <PageIcon icon={r.icon} className="text-[14px]" />}
                      <span className={cn("truncate", !r.title && "text-ink-3")}>{r.title || "Untitled"}</span>
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {others.map((p) => {
                        const v = r.props[p.id];
                        if (v === null || v === undefined || v === "" || v === false) return null;
                        const o = p.options?.find((x) => x.id === v);
                        if ((p.type === "select" || p.type === "status") && o) return <OptionPill key={p.id} option={o} />;
                        if (p.type === "select" || p.type === "status") return null;
                        return <span key={p.id} className="text-xs text-ink-3">{p.type === "checkbox" ? `✓ ${p.name}` : p.type === "date" ? formatDate(String(v)) : String(v)}</span>;
                      })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => onAdd(option?.id ?? null)} disabled={adding} className="mt-1 flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-sm text-ink-3 hover:bg-surface-2 hover:text-ink">
              <Plus className="h-4 w-4" /> New
            </button>
          </div>
        );
      })}
    </div>
  );
}

function formatDate(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  // Fixed locale and zone, so the server and the browser render the same text.
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Text that edits in place and saves on blur or Enter. */
function TextCell({ value, onSave, placeholder, className, inputMode }: { value: string; onSave: (v: string) => void; placeholder?: string; className?: string; inputMode?: "decimal" | "url" }) {
  const [draft, setDraft] = useState(value);
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setDraft(value);
  }
  return (
    <input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      placeholder={placeholder}
      inputMode={inputMode}
      className={cn("h-8 w-full min-w-0 rounded bg-transparent px-1.5 text-ink placeholder:text-ink-3 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-[var(--ring)]", className)}
    />
  );
}

export function ValueCell({ prop, value, onChange, onAddOption }: { prop: DbProp; value: PropValue; onChange: (v: unknown, prop?: DbProp) => void; onAddOption: (o: SelectOption) => void }) {
  switch (prop.type) {
    case "checkbox":
      return (
        <label className="flex h-8 items-center px-1.5">
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" aria-label={prop.name} />
        </label>
      );
    case "date":
      return (
        <input
          type="date"
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
          aria-label={prop.name}
          data-empty={!value}
          className="h-8 w-full rounded bg-transparent px-1.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-[var(--ring)] data-[empty=true]:text-transparent data-[empty=true]:hover:text-ink-3 data-[empty=true]:focus:text-ink"
        />
      );
    case "number":
      return <TextCell value={value === null ? "" : String(value)} onSave={(v) => onChange(v)} inputMode="decimal" className="text-right tabular-nums" />;
    case "url": {
      const href = typeof value === "string" ? normalizeUrl(value) : null;
      return (
        <div className="flex items-center">
          <TextCell value={typeof value === "string" ? value : ""} onSave={(v) => onChange(v)} inputMode="url" className="text-primary" />
          {href && (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="shrink-0 rounded p-1 text-ink-3 hover:text-primary" aria-label="Open link">
              <Link2 className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      );
    }
    case "select":
    case "status":
      return <OptionCell prop={prop} value={typeof value === "string" ? value : null} onChange={onChange} onAddOption={onAddOption} />;
    default:
      return <TextCell value={value === null ? "" : String(value)} onSave={(v) => onChange(v)} />;
  }
}

function OptionCell({ prop, value, onChange, onAddOption }: { prop: DbProp; value: string | null; onChange: (v: unknown, prop?: DbProp) => void; onAddOption: (o: SelectOption) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const current = prop.options?.find((o) => o.id === value);
  const matches = (prop.options ?? []).filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()));
  const exact = prop.options?.some((o) => o.name.toLowerCase() === query.trim().toLowerCase());

  const create = () => {
    const name = query.trim();
    if (!name) return;
    const o: SelectOption = { id: newId(), name, color: COLORS[(prop.options?.length ?? 0) % COLORS.length]! };
    onAddOption(o);
    // The new option isn't in `prop` until the next render, so pass the updated property along.
    onChange(o.id, { ...prop, options: [...(prop.options ?? []), o] });
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(true)} className="flex h-8 w-full items-center rounded px-1.5 text-left hover:bg-surface-2" aria-label={`${prop.name}: ${current?.name ?? "empty"}`}>
        {current ? <OptionPill option={current} /> : <span className="text-ink-3"> </span>}
      </button>
      <Popover open={open} onClose={() => setOpen(false)}>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (matches[0] && (exact || !query.trim())) {
                onChange(matches[0].id);
                setOpen(false);
              } else create();
            }
          }}
          placeholder="Search or create an option"
          className="mb-1 h-8 w-full rounded-md border border-border bg-surface-2 px-2 text-sm text-ink placeholder:text-ink-3 focus:outline-none"
        />
        <div className="max-h-56 overflow-y-auto">
          {matches.map((o) => (
            <button key={o.id} type="button" onClick={() => { onChange(o.id); setOpen(false); }} className="flex w-full items-center rounded-md px-2 py-1.5 hover:bg-surface-2">
              <OptionPill option={o} />
            </button>
          ))}
          {query.trim() && !exact && (
            <button type="button" onClick={create} className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-ink-2 hover:bg-surface-2">
              <Plus className="h-3.5 w-3.5" /> Create <OptionPill option={{ id: "", name: query.trim(), color: COLORS[(prop.options?.length ?? 0) % COLORS.length]! }} />
            </button>
          )}
          {current && (
            <button type="button" onClick={() => { onChange(null); setOpen(false); }} className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-ink-3 hover:bg-surface-2">
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>
      </Popover>
    </div>
  );
}

/** A column header that opens a menu to rename, retype, edit options or delete the property. */
function PropertyHeader({ prop, schema, onSave }: { prop: DbProp; schema: DbSchema; onSave: (s: DbSchema) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(prop.name);
  const Icon = typeIcon[prop.type];
  const update = (patch: Partial<DbProp>) => onSave({ ...schema, props: schema.props.map((p) => (p.id === prop.id ? { ...p, ...patch } : p)) });
  const setOption = (id: string, patch: Partial<SelectOption>) => update({ options: (prop.options ?? []).map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(true)} className="flex h-8 w-full items-center gap-1.5 px-2 text-left hover:bg-surface-2">
        <Icon className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{prop.name}</span> <ChevronDown className="ml-auto h-3 w-3 opacity-60" />
      </button>
      <Popover open={open} onClose={() => { setOpen(false); if (name.trim() && name.trim() !== prop.name) void update({ name: name.trim() }); }} className="w-72">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && (void update({ name: name.trim() }), setOpen(false))}
          maxLength={60}
          aria-label="Property name"
          className="mb-1 h-8 w-full rounded-md border border-border bg-surface-2 px-2 text-sm text-ink focus:outline-none"
        />
        <label className="flex items-center gap-2 px-2 py-1.5 text-ink-2">
          Type
          <select
            value={prop.type}
            onChange={(e) => {
              const t = e.target.value as PropType;
              void update({ type: t, options: t === "select" || t === "status" ? (prop.options ?? []) : undefined });
            }}
            className="ml-auto rounded-md border border-border bg-surface px-1.5 py-1 text-sm text-ink"
          >
            {PROP_TYPES.map((t) => <option key={t} value={t}>{propTypeLabel[t]}</option>)}
          </select>
        </label>
        {(prop.type === "select" || prop.type === "status") && (
          <div className="border-t border-border pt-1">
            <p className="px-2 py-1 text-xs text-ink-3">Options</p>
            <ul className="max-h-48 overflow-y-auto">
              {(prop.options ?? []).map((o) => (
                <li key={o.id} className="flex items-center gap-1 px-1 py-0.5">
                  <select
                    value={o.color}
                    onChange={(e) => void setOption(o.id, { color: e.target.value as OptionColor })}
                    aria-label={`Colour of ${o.name}`}
                    className={cn("w-16 rounded px-1 py-0.5 text-xs", optionClass[o.color])}
                  >
                    {COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <input
                    defaultValue={o.name}
                    onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== o.name && void setOption(o.id, { name: e.target.value.trim() })}
                    maxLength={60}
                    aria-label="Option name"
                    className="h-7 min-w-0 flex-1 rounded bg-transparent px-1.5 text-sm text-ink focus:bg-surface-2 focus:outline-none"
                  />
                  <button type="button" onClick={() => void update({ options: (prop.options ?? []).filter((x) => x.id !== o.id) })} className="rounded p-1 text-ink-3 hover:text-danger" aria-label={`Delete option ${o.name}`}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => void update({ options: [...(prop.options ?? []), { id: newId(), name: `Option ${(prop.options?.length ?? 0) + 1}`, color: COLORS[(prop.options?.length ?? 0) % COLORS.length]! }] })}
              className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-ink-2 hover:bg-surface-2"
            >
              <Plus className="h-3.5 w-3.5" /> Add an option
            </button>
          </div>
        )}
        <div className="mt-1 border-t border-border pt-1">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void onSave({ ...schema, props: schema.props.filter((p) => p.id !== prop.id), groupBy: schema.groupBy === prop.id ? null : schema.groupBy });
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-danger hover:bg-danger-soft"
          >
            <Trash2 className="h-4 w-4" /> Delete property
          </button>
        </div>
      </Popover>
    </div>
  );
}

