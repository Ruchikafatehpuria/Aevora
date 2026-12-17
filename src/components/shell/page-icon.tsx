import { FileText, Table2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** A page's emoji, or a page/database glyph when it has none. */
export function PageIcon({ icon, isDatabase, className }: { icon: string | null; isDatabase?: boolean; className?: string }) {
  if (icon) return <span className={cn("inline-flex shrink-0 items-center justify-center leading-none", className)} aria-hidden>{icon}</span>;
  const Icon = isDatabase ? Table2 : FileText;
  return <Icon className={cn("shrink-0 text-ink-3", className)} aria-hidden />;
}
