import { useEffect } from 'react';
/**
 * CIV-4535 A (Ryan picked a separate tools page): the MCP's full tool list, grouped, moved off /internal/mcp (dev server
 * only). The list is read from the tool definitions the server sends the AI, each with its plain summary (TOOL_SUMMARIES),
 * so it can't drift; the words are in shared/mcpDocsCopy.ts.
 */
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import McpPageLayout from './McpPageLayout';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import ScrollX from '../components/ui/ScrollX';
import { TOOLS, TOOL_SUMMARIES } from '../../scripts/mcp/toolDefs';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { TOOL_GROUPS, type ToolGroup } from '../../shared/mcpToolGroups';
import { MCP_TOOLS_PATH } from '../../shared/rules/paths';
import { tabTitle } from '../../shared/pageNames';

const T = C.tools;
const TITLE = C.contents.tools;

type ToolRow = (typeof TOOLS)[number];
const GROUP_ORDER = Object.keys(TOOL_GROUPS) as ToolGroup[];
const groupOf = (name: string) => GROUP_ORDER.find(g => TOOL_GROUPS[g].includes(name));
/**
 * One section per group, in the groups' listed order (Ryan, 2026-11-22, the group names Find, Schedules, Changes, Planning,
 * Live), so the sidebar menu lists them (CIV-4535: "i liked the sidebar table of contents"). A tool with no group goes in a
 * last Other section, so none is ever dropped.
 */
const TOOL_SECTIONS: readonly { id: string; label: string; tools: readonly ToolRow[] }[] = [
  ...GROUP_ORDER.map(g => ({ id: `tools-${g}`, label: T.groups[g], tools: TOOL_GROUPS[g].map(name => TOOLS.find(t => t.name === name)).filter((t): t is ToolRow => !!t) })),
  { id: 'tools-other', label: T.other, tools: TOOLS.filter(t => !groupOf(t.name)) },
].filter(s => s.tools.length > 0);
/** The Tools table (Ryan, 2026-11-22: "In the MCP page should the Tools section be a table instead", picked 1). */
const toolColumns: DataTableColumn<ToolRow>[] = [
  // Ryan (Questions chat, picked 1: "should the tool like list_agencies always be on the second line below the normal name"):
  // the code name sits on its own line under the plain name, never cut.
  { key: 'tool', header: T.name, rowHeader: true, className: 'font-normal', cell: t => <>{t.title}<span className="block whitespace-nowrap text-[var(--text-muted)]">{t.name}</span></> },
  { key: 'answers', header: T.answers, align: 'left', cell: t => TOOL_SUMMARIES[t.name] },
];

export default function McpToolsPage() {
  useEffect(() => { document.title = tabTitle(TITLE); }, []);
  return (
    <McpPageLayout page={MCP_TOOLS_PATH} items={TOOL_SECTIONS}>
      <PageTitle>{TITLE}</PageTitle>
      <p className={PAGE_LEAD}>{T.intro}</p>
      {TOOL_SECTIONS.map(s => (
        <section key={s.id} className="mt-12" aria-labelledby={s.id}>
          <SectionTitle id={s.id}>{s.label}</SectionTitle>
          <div className="mt-4"><ScrollX><DataTable layout="fill" columns={toolColumns} rows={s.tools} rowKey={t => t.name} caption={s.label} /></ScrollX></div>
        </section>
      ))}
    </McpPageLayout>
  );
}
