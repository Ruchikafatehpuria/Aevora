/** Shared (client + server) definitions for pages, covers, icons and database properties. */
import { z } from "zod";

export const COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type OptionColor = (typeof COLORS)[number];

/** Tag-like pills for select/status options. */
export const optionClass: Record<OptionColor, string> = {
  gray: "bg-stone-200/70 text-stone-700 dark:bg-stone-500/25 dark:text-stone-200",
  brown: "bg-amber-900/10 text-amber-900 dark:bg-amber-800/30 dark:text-amber-200",
  orange: "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200",
  yellow: "bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-200",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
  blue: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200",
  purple: "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200",
  pink: "bg-pink-100 text-pink-800 dark:bg-pink-500/20 dark:text-pink-200",
  red: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200",
};

export const COVERS: Record<string, string> = {
  dawn: "linear-gradient(120deg, #fbd3c4 0%, #f6e7c1 50%, #c9e4de 100%)",
  sea: "linear-gradient(120deg, #a1c4fd 0%, #c2e9fb 100%)",
  forest: "linear-gradient(120deg, #2f5d50 0%, #6a9c78 55%, #c4dfaa 100%)",
  dusk: "linear-gradient(120deg, #41295a 0%, #8e5a9c 50%, #f4a3a8 100%)",
  sand: "linear-gradient(120deg, #e6dace 0%, #f3ece3 100%)",
  ink: "linear-gradient(120deg, #1f2937 0%, #374151 60%, #4b5563 100%)",
  citrus: "linear-gradient(120deg, #f9d423 0%, #ff8e53 100%)",
  mint: "linear-gradient(120deg, #d4fc79 0%, #96e6a1 100%)",
};

export const ICONS = [
  "📄", "📝", "📚", "📖", "🧠", "💡", "✅", "📌", "📎", "🗂️", "📁", "🗒️", "📊", "📈", "🎯", "🚀",
  "⭐", "🔥", "🌱", "🌍", "🏠", "🎓", "💼", "🧪", "🧮", "💻", "🛠️", "⚙️", "🎨", "🎵", "📷", "✈️",
  "🍳", "🏃", "🧘", "💰", "🛒", "📅", "⏰", "🔒", "❤️", "😊", "🤝", "📣", "🧩", "🪴", "☕", "🐞",
];

export const PROP_TYPES = ["text", "number", "select", "status", "date", "checkbox", "url"] as const;
export type PropType = (typeof PROP_TYPES)[number];
export const propTypeLabel: Record<PropType, string> = {
  text: "Text", number: "Number", select: "Select", status: "Status", date: "Date", checkbox: "Checkbox", url: "Link",
};

const Option = z.object({ id: z.string().min(1).max(20), name: z.string().trim().min(1).max(60), color: z.enum(COLORS) });
export type SelectOption = z.infer<typeof Option>;

const Prop = z.object({
  id: z.string().min(1).max(20),
  name: z.string().trim().min(1, "Give the property a name").max(60),
  type: z.enum(PROP_TYPES),
  options: z.array(Option).max(50).optional(),
});
export type DbProp = z.infer<typeof Prop>;

export const DbSchema = z.object({
  props: z.array(Prop).max(25),
  view: z.enum(["table", "board"]),
  /** Property (select or status) the board groups by. */
  groupBy: z.string().nullable(),
});
export type DbSchema = z.infer<typeof DbSchema>;

export type PropValue = string | number | boolean | null;
export type RowProps = Record<string, PropValue>;

export const newId = () => Math.random().toString(36).slice(2, 10);

export function defaultDbSchema(): DbSchema {
  return {
    view: "table",
    groupBy: "status",
    props: [
      {
        id: "status",
        name: "Status",
        type: "status",
        options: [
          { id: "todo", name: "Not started", color: "gray" },
          { id: "doing", name: "In progress", color: "blue" },
          { id: "done", name: "Done", color: "green" },
        ],
      },
      { id: "date", name: "Date", type: "date" },
    ],
  };
}

export function parseDbSchema(raw: unknown): DbSchema {
  const r = DbSchema.safeParse(raw);
  return r.success ? r.data : defaultDbSchema();
}

/** Coerces a value to what the property type expects; null when it doesn't fit. */
export function coerceValue(prop: DbProp, v: unknown): PropValue {
  if (v === null || v === undefined || v === "") return prop.type === "checkbox" ? false : null;
  switch (prop.type) {
    case "text":
      return String(v).slice(0, 2000);
    case "url":
      return String(v).trim().slice(0, 2000);
    case "number": {
      const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, ""));
      return Number.isFinite(n) ? n : null;
    }
    case "checkbox":
      return v === true || v === "true";
    case "date":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    case "select":
    case "status":
      return typeof v === "string" && prop.options?.some((o) => o.id === v) ? v : null;
  }
}

/** Initial values for a new row: the first status option, plus any group value the row was created in. */
export function initialRowProps(schema: DbSchema, preset: RowProps = {}): RowProps {
  const out: RowProps = {};
  for (const p of schema.props) {
    if (p.id in preset) out[p.id] = coerceValue(p, preset[p.id]);
    else if (p.type === "status" && p.options?.length) out[p.id] = p.options[0]!.id;
  }
  return out;
}

/**
 * A row value after its property changed (type, options) or null when it no longer fits: select ids become their
 * names as text, text matching an option name becomes that option, and removed options are cleared.
 */
export function convertValue(before: DbProp, after: DbProp, v: PropValue | undefined): PropValue {
  if (v === undefined || v === null) return after.type === "checkbox" ? false : null;
  const isOpt = (p: DbProp) => p.type === "select" || p.type === "status";
  if (isOpt(before)) {
    const name = before.options?.find((o) => o.id === v)?.name ?? null;
    if (isOpt(after)) return after.options?.some((o) => o.id === v) ? v : (after.options?.find((o) => o.name === name)?.id ?? null);
    return coerceValue(after, name);
  }
  if (isOpt(after)) {
    const text = String(v).trim().toLowerCase();
    return after.options?.find((o) => o.name.toLowerCase() === text)?.id ?? null;
  }
  return coerceValue(after, v);
}

/** "Status: Done · Date: 2026-12-20", so search and the assistant can see a row's properties. */
export function propsSummary(schema: DbSchema, props: RowProps) {
  const parts: string[] = [];
  for (const p of schema.props) {
    const v = props[p.id];
    if (v === null || v === undefined || v === "" || v === false) continue;
    const shown = p.type === "select" || p.type === "status" ? p.options?.find((o) => o.id === v)?.name : p.type === "checkbox" ? "yes" : String(v);
    if (shown) parts.push(`${p.name}: ${shown}`);
  }
  return parts.join(" · ");
}
