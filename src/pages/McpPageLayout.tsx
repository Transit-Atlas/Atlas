import type { ReactNode } from 'react';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MCP_ANALYTICS_PATH, MCP_ANALYTICS_COMBINED_PATH, MCP_QUESTIONS_PATH, MCP_TESTING_PATH, MCP_DOCS_PATH, MCP_GENERATE_PATH, MCP_SETUP_PATH, MCP_TOOLS_PATH, MCP_USERS_PATH } from '../../shared/rules/paths';
import { PAGE_NAMES } from '../../shared/pageNames';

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
  { href: MCP_ANALYTICS_COMBINED_PATH, label: C.contents.combined },
] as const;

/**
 * The one layout for every MCP page (Ryan: "this page is so chaotic right now"; earlier, CIV-4978: "the titles here are in
 * different places"): one width, the same side menu. The MCP page lists its subpages; a subpage has MCP as its back link
 * ("sholdnt mcp have a back arrow not a front arrow forward") and the other subpages as links. Guard: mcpPageLayout.test.ts.
 */
export default function McpPageLayout({ page, title, items = [], children }: { page: string | null; title?: string; items?: readonly { id: string; label: string }[]; children: ReactNode }) {
  const links = MCP_SUBPAGES.filter(p => p.href !== page).map(p => ({ href: p.href, label: p.label }));
  return (
    <DocsPageLayout width="wide" contents={{ title, items, links, ...(page ? { back: { href: MCP_DOCS_PATH, label: PAGE_NAMES.mcpDocs } } : {}) }}>
      {children}
    </DocsPageLayout>
  );
}
