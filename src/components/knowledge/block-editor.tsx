"use client";

import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import { createContext, useContext, useMemo } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { BlockNoteEditor, BlockNoteSchema, defaultBlockSpecs, filterSuggestionItems, insertOrUpdateBlockForSlashMenu, type PartialBlock } from "@blocknote/core";
import { createReactBlockSpec, getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote, type DefaultReactSuggestionItem } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { FileText, Table2 } from "lucide-react";
import { PageIcon } from "@/components/shell/page-icon";

export type LinkedPage = { id: string; title: string; icon: string | null; isDatabase: boolean };

const PagesContext = createContext<Map<string, LinkedPage>>(new Map());

/** A link to a sub-page (or any page), shown as a row like in the sidebar. */
const PageLinkBlock = createReactBlockSpec(
  { type: "pageLink", propSchema: { pageId: { default: "" } }, content: "none" },
  {
    render: function PageLinkRender({ block }) {
      const pages = useContext(PagesContext);
      const p = pages.get(block.props.pageId);
      return (
        <Link
          href={`/knowledge/${block.props.pageId}`}
          contentEditable={false}
          className="my-0.5 flex w-full items-center gap-2 rounded-md px-1 py-1 font-medium text-ink underline decoration-border-strong underline-offset-4 hover:bg-surface-2"
        >
          {p ? <PageIcon icon={p.icon} isDatabase={p.isDatabase} className="h-[18px] w-[18px] text-[17px]" /> : <FileText className="h-[18px] w-[18px] text-ink-3" />}
          <span className={p?.title ? "" : "text-ink-3"}>{p ? p.title || "Untitled" : "Page not found"}</span>
        </Link>
      );
    },
    toExternalHTML: function PageLinkHtml({ block }) {
      const pages = useContext(PagesContext);
      const p = pages.get(block.props.pageId);
      return (
        <p>
          <a href={`/knowledge/${block.props.pageId}`}>{p?.title || "Untitled"}</a>
        </p>
      );
    },
  },
);

// File, video and audio blocks need uploads, which pages don't have yet; images can still be added by link.
const blockSpecs = Object.fromEntries(Object.entries(defaultBlockSpecs).filter(([k]) => !["file", "video", "audio"].includes(k))) as Omit<typeof defaultBlockSpecs, "file" | "video" | "audio">;
export const schema = BlockNoteSchema.create({ blockSpecs: { ...blockSpecs, pageLink: PageLinkBlock() } });
type Editor = typeof schema.BlockNoteEditor;
export type Blocks = Editor["document"];

/** Turns an older markdown note into blocks the first time it opens. */
function fromMarkdown(markdown: string) {
  if (!markdown.trim()) return undefined;
  try {
    const tmp = BlockNoteEditor.create({ schema });
    const blocks = tmp.tryParseMarkdownToBlocks(markdown);
    return blocks.length ? (blocks as PartialBlock<typeof schema.blockSchema>[]) : undefined;
  } catch {
    return undefined;
  }
}

export function BlockEditor({
  content,
  markdown,
  pages,
  editable,
  onChange,
  onCreatePage,
}: {
  content: unknown[] | null;
  markdown: string;
  pages: LinkedPage[];
  editable: boolean;
  onChange: (content: unknown[], markdown: string) => void;
  /** Creates a sub-page and returns its id. */
  onCreatePage: (database: boolean) => Promise<string | null>;
}) {
  const { resolvedTheme } = useTheme();
  const initialContent = useMemo(
    () => (content && content.length ? (content as PartialBlock<typeof schema.blockSchema>[]) : fromMarkdown(markdown)),
    // Only on first render: the editor owns the document after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const editor = useCreateBlockNote({ schema, initialContent });
  const pageMap = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const slashItems = (ed: Editor): DefaultReactSuggestionItem[] => {
    const newPage = (database: boolean): DefaultReactSuggestionItem => ({
      title: database ? "Database" : "Page",
      subtext: database ? "A table or board of pages inside this page" : "Embed a sub-page inside this page",
      aliases: database ? ["table", "board", "db", "kanban"] : ["page", "subpage", "sub-page"],
      group: "Pages",
      icon: database ? <Table2 size={18} /> : <FileText size={18} />,
      onItemClick: async () => {
        const id = await onCreatePage(database);
        if (id) insertOrUpdateBlockForSlashMenu(ed, { type: "pageLink", props: { pageId: id } });
      },
    });
    return [...getDefaultReactSlashMenuItems(ed), newPage(false), newPage(true)];
  };

  return (
    <PagesContext.Provider value={pageMap}>
      <BlockNoteView
        editor={editor}
        editable={editable}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        slashMenu={false}
        className="syncly-editor -mx-[54px]"
        onChange={() => onChange(editor.document, editor.blocksToMarkdownLossy(editor.document))}
      >
        <SuggestionMenuController triggerCharacter="/" getItems={async (query) => filterSuggestionItems(slashItems(editor), query)} />
      </BlockNoteView>
    </PagesContext.Provider>
  );
}
