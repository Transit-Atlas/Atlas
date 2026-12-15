import { useEffect } from 'react';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import PageSection, { PageTable, PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import FigureTile, { FigureTiles } from '../components/ui/FigureTile';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import { useFetchJson } from '../hooks/useFetchJson';
import { tabTitle } from '../../shared/pageNames';
import { compactCountText, countText } from '../../shared/numberText';
import { shortDate } from '../../shared/dateText';
import { LOADING_LABEL } from '../../shared/noticeCopy/emptyStates';
import { BUILD_STATS_API_URL, BUILD_STATS_COPY as C, BUILD_STATS_TOOLS, NO_TOKENS, sumBy, tokenTotal, type BuildStatsResponse, type TokenCounts } from '../../shared/buildStats';

/**
 * CIV-5812: the internal Build stats page. First pass (Ryan asked for tokens first): AI tokens from the chats' logs on this
 * Mac, read by local-api each time the page opens, so it never needs a manual step.
 */
const SECTIONS = [
  { id: 'build-overview', label: C.nav.overview },
  { id: 'build-daily', label: C.nav.daily },
  { id: 'build-chats', label: C.nav.chats },
] as const;

interface Row { key: string; label: string; tokens: TokenCounts }

/** Total first, then each kind of token, all sortable. */
function tokenColumns(first: string): DataTableColumn<Row>[] {
  const col = (key: keyof TokenCounts, header: string): DataTableColumn<Row> =>
    ({ key, header, cell: r => countText(r.tokens[key]), sortValue: r => r.tokens[key] });
  return [
    { key: 'label', header: first, rowHeader: true, cell: r => r.label },
    { key: 'total', header: C.columns.total, cell: r => countText(tokenTotal(r.tokens)), sortValue: r => tokenTotal(r.tokens) },
    col('input', C.columns.input), col('cacheRead', C.columns.cacheRead), col('cacheWrite', C.columns.cacheWrite), col('output', C.columns.output),
  ];
}

export default function BuildStatsPage() {
  const load = useFetchJson(BUILD_STATS_API_URL, d => d as BuildStatsResponse);
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  const data = load.state === 'loading' ? null : load.data && Array.isArray(load.data.days) ? load.data : undefined;
  const byTool = data ? sumBy(data.days, d => d.tool) : new Map();
  const byDay = data ? sumBy(data.days, d => d.day) : new Map();
  const byChat = data ? sumBy(data.days, d => d.chat) : new Map();
  const dayRows: Row[] = [...byDay].sort((a, b) => b[0].localeCompare(a[0])).map(([day, tokens]) => ({ key: day, label: day, tokens }));
  const chatRows: Row[] = [...byChat].sort((a, b) => tokenTotal(b[1]) - tokenTotal(a[1])).map(([chat, tokens]) => ({ key: chat, label: chat, tokens }));
  return (
    <DocsPageLayout contents={{ title: C.title, items: data ? SECTIONS.map(s => ({ id: s.id, label: s.label })) : [] }}>
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      {data === null ? <p className={PAGE_LEAD}>{LOADING_LABEL}</p>
        : !data ? <p className={PAGE_LEAD}>{C.unavailable}</p>
          : (
            <>
              <PageSection id={SECTIONS[0].id} title={SECTIONS[0].label}>
                <FigureTiles
                  top={BUILD_STATS_TOOLS.map(tool => {
                    const t: TokenCounts = byTool.get(tool) ?? NO_TOKENS;
                    return <FigureTile key={tool} name={tool} value={compactCountText(tokenTotal(t))} shorter={C.allTime} note={C.totalNote(compactCountText(t.output))} />;
                  })}
                  bottom={null}
                />
                <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{C.logsNote}</p>
                {dayRows.length > 0 && <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{C.startsNote(shortDate(dayRows.at(-1)!.key) ?? dayRows.at(-1)!.key)}</p>}
              </PageSection>
              <PageSection id={SECTIONS[1].id} title={SECTIONS[1].label}>
                <PageTable>
                  <DataTable layout="page" caption={SECTIONS[1].label} columns={tokenColumns(C.columns.day)} rows={dayRows} rowKey={r => r.key} />
                </PageTable>
              </PageSection>
              <PageSection id={SECTIONS[2].id} title={SECTIONS[2].label}>
                <PageTable>
                  <DataTable layout="page" caption={SECTIONS[2].label} columns={tokenColumns(C.columns.chat)} rows={chatRows} rowKey={r => r.key} />
                </PageTable>
              </PageSection>
            </>
          )}
    </DocsPageLayout>
  );
}
