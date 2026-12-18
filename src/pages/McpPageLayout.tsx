import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MCP_ANALYTICS_PATH, MCP_ANALYTICS_COMBINED_PATH, MCP_QUESTIONS_PATH, MCP_TESTING_PATH, MCP_DOCS_PATH, MCP_GENERATE_PATH, MCP_SETUP_PATH, MCP_TOOLS_PATH, MCP_USERS_PATH } from '../../shared/rules/paths';
import { PAGE_NAMES } from '../../shared/pageNames';
import { recentDateTimeText, figuresUpdatedLine } from '../../shared/dateText';

/** The MCP's pages, in the side menu's order (Ryan: "Why not make a page for Users and Analytrics"). */
export const MCP_SUBPAGES = [
  { href: MCP_USERS_PATH, label: C.contents.testers },
  { href: MCP_ANALYTICS_PATH, label: C.contents.analytics },
  { href: MCP_TESTING_PATH, label: C.contents.testing },
  { href: MCP_QUESTIONS_PATH, label: C.contents.questions },
  { href: MCP_TOOLS_PATH, label: C.contents.tools },
  { href: MCP_SETUP_PATH, label: C.contents.connect },
  { href: MCP_GENERATE_PATH, label: C.contents.generate },
  // CIV-5775: the earlier page, kept until Ryan says to remove it.
  { href: MCP_ANALYTICS_COMBINED_PATH, label: C.combinedPage },
] as const;

/**
 * The one layout for every MCP page (Ryan: "this page is so chaotic right now"; earlier, CIV-4978: "the titles here are in
 * different places"): one width, the same side menu. The MCP page lists its subpages; a subpage has MCP as its back link
 * ("sholdnt mcp have a back arrow not a front arrow forward") and the other subpages as links. Guard: mcpPageLayout.test.ts.
 */
const NO_FIGURES_READ_REPORT = (_iso: string) => {};

/**
 * CIV-6102: a figures section inside McpPageLayout reports when its read landed, through this context, so the page
 * passes no reporting prop to each section (the pages keep the one shared shape their guards check: CIV-5775's
 * split pages, CIV-5591's shared Overview). The page keeps the latest time (useMcpFiguresReadAt) and hands it back
 * as `figuresReadAt`; sections outside a layout, or a page passing no report, report to nothing.
 */
const MCP_FIGURES_READ_REPORT = createContext<(iso: string) => void>(NO_FIGURES_READ_REPORT);

export function useMcpFiguresReadReport(): (iso: string) => void {
  return useContext(MCP_FIGURES_READ_REPORT);
}

export default function McpPageLayout({ page, title, items = [], updated, figuresReadAt, onFiguresRead, children }: { page: string | null; title?: string; items?: readonly { id: string; label: string }[]; updated?: string; figuresReadAt?: string | null; onFiguresRead?: (iso: string) => void; children: ReactNode }) {
  const links = MCP_SUBPAGES.filter(p => p.href !== page).map(p => ({ href: p.href, label: p.label }));
  // CIV-6102: the shared "Figures as of …" line under the menu's sections, from when the page's figures were read.
  const updatedLine = updated ?? (figuresReadAt ? figuresUpdatedLine(recentDateTimeText(figuresReadAt) ?? figuresReadAt) : undefined);
  return (
    <DocsPageLayout width="wide" contents={{ title, items, links, updated: updatedLine, ...(page ? { back: { href: MCP_DOCS_PATH, label: PAGE_NAMES.mcpDocs } } : {}) }}>
      <MCP_FIGURES_READ_REPORT.Provider value={onFiguresRead ?? NO_FIGURES_READ_REPORT}>
        {children}
      </MCP_FIGURES_READ_REPORT.Provider>
    </DocsPageLayout>
  );
}

/**
 * CIV-6102: the latest time an MCP page's figures were read (ISO), for McpPageLayout's `figuresReadAt`. A page's
 * figure sections report each read they complete (useFetchJson's `readAt`); the page keeps the latest, so the line
 * says when the newest figures on it landed. Nothing is read here: reporting a read that already happened.
 */
export function useMcpFiguresReadAt() {
  const [readAt, setReadAt] = useState<string | null>(null);
  const report = useCallback((iso: string) => setReadAt(now => (now && now > iso ? now : iso)), []);
  const line = readAt ? figuresUpdatedLine(recentDateTimeText(readAt) ?? readAt) : undefined;
  return { readAt, report, line };
}

/** CIV-6102: the same line under the page title where the side menu is not shown (narrow screens). */
export function McpFiguresUpdatedLine({ line }: { line?: string }) {
  return line ? <p data-page-updated className="mt-3 text-sm leading-6 text-[var(--text-muted)] lg:hidden">{line}</p> : null;
}
