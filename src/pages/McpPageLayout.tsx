import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MCP_ANALYTICS_PATH, MCP_QUESTIONS_PATH, MCP_TESTING_PATH, MCP_DOCS_PATH, MCP_GENERATE_PATH, MCP_SETUP_PATH, MCP_TOOLS_PATH, MCP_USERS_PATH } from '../../shared/rules/paths';
import { PAGE_NAMES } from '../../shared/pageNames';
import { recentDateTimeText, figuresUpdatedLine } from '../../shared/dateText';

/**
 * The MCP's pages, in the side menu's order (Ryan: "Why not make a page for Users and Analytrics"). CIV-6894 (Ryan: "we need to
 * come up w a better way to organize these isdebars of links bc likehalf these are actual like dashboards and tools for example
 * is just a info page", picked 1): grouped under Dashboards, Setup and Reference.
 */
export const MCP_SUBPAGES = [
  { href: MCP_ANALYTICS_PATH, label: C.contents.analytics, group: C.menuGroups.dashboards },
  { href: MCP_TESTING_PATH, label: C.contents.testing, group: C.menuGroups.dashboards },
  { href: MCP_USERS_PATH, label: C.contents.testers, group: C.menuGroups.dashboards },
  { href: MCP_QUESTIONS_PATH, label: C.contents.questions, group: C.menuGroups.dashboards },
  { href: MCP_SETUP_PATH, label: C.contents.connect, group: C.menuGroups.setup },
  { href: MCP_GENERATE_PATH, label: C.contents.generate, group: C.menuGroups.setup },
  { href: MCP_TOOLS_PATH, label: C.contents.tools, group: C.menuGroups.reference },
] as const;

/**
 * The one layout for every MCP page (Ryan: "this page is so chaotic right now"; earlier, CIV-4978: "the titles here are in
 * different places"): one width, the same side menu. CIV-6894 (Ryan: "The transition between this and other page menus needs to
 * be better too"): the menu lists MCP and every one of its pages on all of them, the open one marked, under the page's own
 * sections; MCP is a back link elsewhere ("sholdnt mcp have a back arrow not a front arrow forward"). Guards:
 * mcpPageLayout.test.ts, mcpMenuGroups-6894.test.tsx.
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

export default function McpPageLayout({ page, title, items = [], updated, figuresReadAt, onFiguresRead, children }: { page: string; title?: string; items?: readonly { id: string; label: string }[]; updated?: string; figuresReadAt?: string | null; onFiguresRead?: (iso: string) => void; children: ReactNode }) {
  const home = { href: MCP_DOCS_PATH, label: PAGE_NAMES.mcpDocs };
  const isHome = page === home.href;
  const links = [...(isHome ? [{ ...home, current: true }] : []), ...MCP_SUBPAGES.map(p => ({ ...p, current: p.href === page }))];
  // CIV-6102: the shared "Figures as of …" line under the menu's sections, from when the page's figures were read.
  const updatedLine = updated ?? (figuresReadAt ? figuresUpdatedLine(recentDateTimeText(figuresReadAt) ?? figuresReadAt) : undefined);
  return (
    <DocsPageLayout width="wide" contents={{ title, items, links, pagesLabel: home.label, updated: updatedLine, ...(isHome ? {} : { back: home }) }}>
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
