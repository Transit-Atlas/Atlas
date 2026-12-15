import { useState } from 'react';
import MenuButton from '../../components/ui/MenuButton';
import { joinList } from '../../../shared/overflowText';
import { MCP_INCLUDE_DEFAULT, MCP_INCLUDES, type McpInclude } from '../../../shared/mcpInclude';
import { PAGE_LEAD } from '../../components/ui/PageSection';
import { SectionTitle } from '../../components/ui/PageTitle';
import { MCP_DOCS as C, MCP_TESTERS_SECTION_ID } from '../../../shared/mcpDocsCopy';
import { MCP_LINK_KINDS, MCP_LINK_KIND_DEFAULT, type McpLinkKind } from '../../../shared/mcpLinks';
import type { McpTester } from '../../../shared/mcpTesters';
import { MCP_CHECKS_KEY, MCP_UNKNOWN_APP_KEY, mcpClientAppName } from '../../../shared/mcpTestTally';
import { MCP_OTHER_APPS_KEY } from '../../../shared/mcpCallLog';

/** CIV-5532: the pieces the MCP pages (overview, Users, Analytics, Generate) share, split out of McpDocsPage. */

// The "On this page" menu and each section heading are the same one word (Ryan, 2026-11-22; CIV-4535, Editorial's list).
// Ryan: "this page is so chaotic right now and so complex and so difficult to visually look at" … "Why not make a page for
// Users and Analytrics": the MCP page is the overview (version, intro, freshness); Users and Analytics are their own pages.
export const SECTIONS = [
  { id: 'mcp-freshness', label: C.contents.freshness },
  { id: MCP_TESTERS_SECTION_ID, label: C.contents.testers },
  { id: 'mcp-usage', label: C.contents.usage },
  { id: 'mcp-rounds', label: C.contents.tests },
  { id: 'mcp-questions', label: C.contents.questions },
  { id: 'mcp-calls', label: C.contents.calls },
  { id: 'mcp-external-questions', label: C.contents.externalQuestions },
] as const;

// #1671: the same lead style as the other internal pages.
export const PARAGRAPH = PAGE_LEAD;

export function Section({ id, children }: { id: (typeof SECTIONS)[number]['id']; children: React.ReactNode }) {
  return (
    <section className="mt-12" aria-labelledby={id}>
      <SectionTitle id={id}>{SECTIONS.find(s => s.id === id)!.label}</SectionTitle>
      {children}
    </section>
  );
}

export const TT = C.tests;

/** The shared outline pill as the card's action button (Save, Rename, Add row, Remove, Stop link). */
export const ACTION_PILL = { tone: 'control', size: 'segment', 'aria-pressed': undefined, className: 'disabled:opacity-40 disabled:cursor-default' } as const;
export const kindOf = (t: McpTester): McpLinkKind => t.kind ?? MCP_LINK_KIND_DEFAULT;
export const KIND_OPTIONS = MCP_LINK_KINDS.map(k => [k, C.testers.kinds[k]] as const);

const CL = C.calls;
/**
 * CIV-5501 (Ryan: "then is there not a better way to name it"): an app's plain name, with the raw client name it logged as
 * the hover text; a client with no plain name shows the raw one.
 */
/** An app key's name as the App list shows it (CIV-5529 shares it with each link's app breakdown). */
export function clientName(key: string | null): string {
  if (key == null) return CL.unknownApp;
  if (key === MCP_OTHER_APPS_KEY) return CL.otherApps;
  if (key === MCP_UNKNOWN_APP_KEY) return CL.unnamedApp;
  return (key === MCP_CHECKS_KEY ? CL.checksApp : mcpClientAppName(key)) ?? key;
}

/**
 * CIV-5502, CIV-5772: the one Include menu (which links' calls and tests to count; External alone to start, at least one
 * picked), shared by Analytics and Questions so both filter the same way.
 */
export function useInclude(initial: readonly McpInclude[] = MCP_INCLUDE_DEFAULT) {
  const [include, setInclude] = useState<readonly McpInclude[]>(initial);
  const toggle = (g: McpInclude) => setInclude(now => (now.includes(g) ? (now.length > 1 ? now.filter(x => x !== g) : now) : MCP_INCLUDES.filter(x => x === g || now.includes(x))));
  const menu = (
    <MenuButton
      multiple
      label={C.include.button(joinList(include.map(g => C.include.options[g])))}
      values={include}
      onToggle={toggle}
      options={MCP_INCLUDES.map(g => ({ key: g, label: C.include.options[g] }))}
    />
  );
  return { include, menu };
}
