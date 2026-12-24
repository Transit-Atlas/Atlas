import { useEffect } from 'react';
import McpPageLayout, { McpFiguresUpdatedLine, useMcpFiguresReadAt } from './McpPageLayout';
import { PageTitle } from '../components/ui/PageTitle';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import { LIVE_FEED_STATE_LABEL } from '../../shared/noticeCopy';
import { LiveStatusDot } from '../apps/live/components/LiveStatusPill';
import { useMcpDataFreshness, type McpDataFreshness } from '../hooks/useMcpDataFreshness';
import { SERVER_VERSION } from '../../mcp/toolDefs';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { tabTitle } from '../../shared/pageNames';
import { MCP_DOCS_PATH } from '../../shared/rules/paths';
import { PARAGRAPH, SECTIONS, Section } from './mcp/mcpShared';

/**
 * CIV-1900: the internal docs page for the Atlas Studio MCP (dev server only, linked from /internal). The tool list and
 * the setup steps are their own pages (CIV-4535), linked under the On this page menu (CIV-4614); the words are in shared/mcpDocsCopy.ts.
 * CIV-5532: the Users and Analytics pages' parts, and the pieces the MCP pages share, live in src/pages/mcp/.
 */

/** CIV-4535 B: Editorial's freshness table (Data | How current). */
type FreshnessRow = (typeof C.freshness.rows)[number];
/** CIV-4892: the freshness each row's dot reads, in the rows' order (Schedules, Live now, Live past). */
const FRESHNESS_ROW_KEYS = ['schedules', 'liveNow', 'livePast'] as const satisfies readonly (keyof McpDataFreshness)[];
/** CIV-4892 (Ryan picked a dot on each row): Live's status dot before each row's name, from that data's real freshness. */
const freshnessColumns = (f: McpDataFreshness): DataTableColumn<FreshnessRow>[] => [
  { key: 'data', header: C.freshness.data, rowHeader: true, className: 'font-normal', cell: r => {
    const status = f[FRESHNESS_ROW_KEYS[C.freshness.rows.indexOf(r)]];
    return (
      <span className="inline-flex items-center gap-2">
        {status && <span title={LIVE_FEED_STATE_LABEL[status]} aria-label={LIVE_FEED_STATE_LABEL[status]} role="img" className="inline-flex"><LiveStatusDot status={status} /></span>}
        {r.data}
      </span>
    );
  } },
  { key: 'current', header: C.freshness.current, align: 'left', cell: r => r.current },
];

export default function McpDocsPage() {
  // CIV-6102: when the figures were read, in the side menu (under the title on narrow screens).
  const figures = useMcpFiguresReadAt();
  const freshness = useMcpDataFreshness(figures.report);
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  return (
    <McpPageLayout page={MCP_DOCS_PATH} items={SECTIONS.filter(x => x.id === 'mcp-freshness')} figuresReadAt={figures.readAt}>
      {/* CIV-4535 B: the server version beside the page title. */}
      <div className="flex flex-wrap items-baseline gap-x-4">
        <PageTitle>{C.title}</PageTitle>
        <span className="text-sm text-[var(--text-muted)]">{C.freshness.version(SERVER_VERSION)}</span>
      </div>
      <McpFiguresUpdatedLine line={figures.line} />
      <p className={PARAGRAPH}>{C.intro}</p>

      <Section id="mcp-freshness">
        <div className="mt-4"><ScrollX><DataTable layout="fill" columns={freshnessColumns(freshness)} rows={C.freshness.rows} rowKey={r => r.data} caption={C.contents.freshness} /></ScrollX></div>
      </Section>
    </McpPageLayout>
  );
}
