import { useEffect } from 'react';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import PageSection, { PageTable, PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import FigureTile, { FigureTiles } from '../components/ui/FigureTile';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import { useFetchJson } from '../hooks/useFetchJson';
import { tabTitle } from '../../shared/pageNames';
import { compactCountParts, compactCountText, countText, percentText } from '../../shared/numberText';
import { MISSING_VALUE } from '../../shared/missingValue';
import { recentDateTimeText, shortDate } from '../../shared/dateText';
import { BUILD_STATS_API_URL, BUILD_STATS_COPY as C, BUILD_STATS_TOOLS, NO_TOKENS, sumBy, tokenTotal, type BuildStatsResponse, type TokenCounts, type WorkDay } from '../../shared/buildStats';

/**
 * CIV-5812: the internal Build stats page. First pass (Ryan asked for tokens first): AI tokens from the chats' logs on this
 * Mac, read by local-api each time the page opens, so it never needs a manual step.
 */
const SECTIONS = [
  { id: 'build-overview', label: C.nav.overview },
  { id: 'build-work', label: C.nav.work },
  { id: 'build-daily', label: C.nav.daily },
  { id: 'build-chats', label: C.nav.chats },
] as const;

const workColumns: DataTableColumn<WorkDay>[] = [
  { key: 'day', header: C.columns.day, rowHeader: true, cell: w => w.day },
  { key: 'activeHours', header: C.columns.activeHours, cell: w => (w.activeHours == null ? MISSING_VALUE : countText(w.activeHours)), sortValue: w => w.activeHours },
  { key: 'commits', header: C.columns.commits, cell: w => countText(w.commits), sortValue: w => w.commits },
];

interface Row { key: string; label: string; tool?: string; tokens: TokenCounts }

/** Total first, then each kind of token, all sortable. */
function tokenColumns(first: string, withTool = false): DataTableColumn<Row>[] {
  const col = (key: keyof TokenCounts, header: string): DataTableColumn<Row> =>
    ({ key, header, cell: r => countText(r.tokens[key]), sortValue: r => r.tokens[key], narrowHide: true });
  return [
    { key: 'label', header: first, rowHeader: true, cell: r => r.label },
    ...(withTool ? [{ key: 'tool', header: C.columns.tool, cell: (r: Row) => r.tool ?? '' }] : []),
    { key: 'total', header: C.columns.total, cell: r => countText(tokenTotal(r.tokens)), sortValue: r => tokenTotal(r.tokens) },
    col('input', C.columns.input), col('cacheRead', C.columns.cacheRead), col('cacheWrite', C.columns.cacheWrite), col('output', C.columns.output),
  ];
}

export default function BuildStatsPage() {
  const load = useFetchJson(BUILD_STATS_API_URL, d => d as BuildStatsResponse);
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  const data = load.state === 'loading' ? null : load.data && Array.isArray(load.data.days) ? load.data : undefined;
  const byTool = data ? sumBy(data.days, d => d.tool) : new Map();
  const byDay = data ? sumBy(data.days, d => `${d.day}|${d.tool}`) : new Map();
  const byChat = data ? sumBy(data.days, d => d.chat) : new Map();
  // Newest day first, its tools in the tiles' order.
  const toolOrder = (key: string) => BUILD_STATS_TOOLS.indexOf(key.split('|')[1] as (typeof BUILD_STATS_TOOLS)[number]);
  const dayRows: Row[] = [...byDay].sort((a, b) => b[0].slice(0, 10).localeCompare(a[0].slice(0, 10)) || toolOrder(a[0]) - toolOrder(b[0]))
    .map(([key, tokens]) => ({ key, label: key.split('|')[0], tool: key.split('|')[1], tokens }));
  const work = data?.work ?? [];
  const sumWork = (k: 'activeHours' | 'commits') => work.reduce((s, w) => s + (w[k] ?? 0), 0);
  const chatRows: Row[] = [...byChat].sort((a, b) => tokenTotal(b[1]) - tokenTotal(a[1])).map(([chat, tokens]) => ({ key: chat, label: chat, tokens }));
  return (
    <DocsPageLayout contents={{ title: C.title, items: data ? SECTIONS.map(s => ({ id: s.id, label: s.label })) : [] }}>
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      {data === null ? <p className={PAGE_LEAD}>{C.loading}</p>
        : !data ? <p className={PAGE_LEAD}>{C.unavailable}</p>
          : (
            <>
              <PageSection id={SECTIONS[0].id} title={SECTIONS[0].label}>
                <FigureTiles
                  topFour
                  bottomFour
                  top={BUILD_STATS_TOOLS.map(tool => {
                    const t: TokenCounts = byTool.get(tool) ?? NO_TOKENS;
                    const total = tokenTotal(t), { figure, word } = compactCountParts(total);
                    return <FigureTile key={tool} name={tool} value={figure} shorter={C.tileUnit(word)} note={C.totalNote(compactCountText(t.output), percentText(total ? t.cacheRead / total : 0))} />;
                  })}
                  bottom={[
                    ...(work.length ? [
                      <FigureTile key="hours" name={C.activeHours} value={countText(sumWork('activeHours'))} note={C.activeHoursNote} />,
                      <FigureTile key="commits" name={C.commits} value={countText(sumWork('commits'))} note={C.commitsNote} />,
                    ] : []),
                    <FigureTile key="emails" name={C.emails} value={MISSING_VALUE} note={C.waitsOnKey} />,
                    <FigureTile key="spend" name={C.apiSpend} value={MISSING_VALUE} note={C.waitsOnKey} />,
                  ]}
                />
                <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{recentDateTimeText(data.readAt) ? `${C.asOf(recentDateTimeText(data.readAt)!)} ` : ''}{C.logsNote}</p>
                {dayRows.length > 0 && <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{C.startsNote(shortDate(dayRows.at(-1)!.label) ?? dayRows.at(-1)!.label)}</p>}
              </PageSection>
              <PageSection id={SECTIONS[1].id} title={SECTIONS[1].label}>
                <PageTable>
                  <DataTable layout="page" narrowFit caption={SECTIONS[1].label} columns={workColumns} rows={work} rowKey={w => w.day} />
                </PageTable>
              </PageSection>
              <PageSection id={SECTIONS[2].id} title={SECTIONS[2].label}>
                <PageTable>
                  <DataTable layout="page" narrowFit caption={SECTIONS[2].label} columns={tokenColumns(C.columns.day, true)} rows={dayRows} rowKey={r => r.key} />
                </PageTable>
              </PageSection>
              <PageSection id={SECTIONS[3].id} title={SECTIONS[3].label}>
                <PageTable>
                  <DataTable layout="page" narrowFit caption={SECTIONS[3].label} columns={tokenColumns(C.columns.chat)} rows={chatRows} rowKey={r => r.key} />
                </PageTable>
              </PageSection>
            </>
          )}
    </DocsPageLayout>
  );
}
