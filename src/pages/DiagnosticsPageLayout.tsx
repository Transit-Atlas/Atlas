import type { ReactNode } from 'react';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import { INTERNAL_GROUPS, INTERNAL_HOME_TITLE } from '../../shared/internalPages';
import { INTERNAL_PATH } from '../../shared/rules/paths';

/**
 * The layout for a Diagnostics page (CIV-5129, Ryan: "shoudlt his ui be updated at all too"), the same as the MCP pages'
 * (McpPageLayout): one width and the side menu, with the page's sections, the internal home as the back link and the other
 * Diagnostics pages as links.
 */
export default function DiagnosticsPageLayout({ path, title, items, children }: { path: string; title: string; items: readonly { id: string; label: string }[]; children: ReactNode }) {
  // The other pages in this page's group on the internal home (Diagnostics), in its order.
  const group = INTERNAL_GROUPS.find(g => g.pages.some(p => p.path === path))?.pages ?? [];
  const links = group.filter(p => p.path !== path).map(p => ({ href: p.path, label: p.title }));
  return (
    <DocsPageLayout width="wide" contents={{ title, items, links, back: { href: INTERNAL_PATH, label: INTERNAL_HOME_TITLE } }}>
      {children}
    </DocsPageLayout>
  );
}
