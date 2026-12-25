import { useCallback, useEffect, useState } from 'react';
import { MCP_TESTERS_API_URL, MCP_TOOL_CHART_MIN_CALLS, usageWindowStartIso } from '../../../shared/mcpTesters';
import { countText, percentText } from '../../../shared/numberText';
import { MCP_CHECKS_KEY, MCP_UNKNOWN_APP_KEY, mcpClientKey } from '../../../shared/mcpTestTally';
import { callTotals, hostedVersionRows, MCP_OTHER_APPS_KEY, toolsToName, withOtherApps, type McpCallTotal, type McpCallsResponse, type McpVersionRow } from '../../../shared/mcpCallLog';
import { MCP_VERSIONS_SHOWN } from '../../../shared/rules/limits';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { included, MCP_INCLUDES, type McpInclude } from '../../../shared/mcpInclude';
import { closeLabel } from '../../../shared/noticeCopy';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { shortDate } from '../../../shared/dateText';
import { MCP_TOOLS_PATH } from '../../../shared/rules/paths';
import { TOOL_SUMMARIES } from '../../../mcp/toolDefs';
import ScatterPlot from '../../components/charts/ScatterPlot';
import Tabs from '../../components/ui/Tabs';
import DataTable, { figureColumn, nameColumn, type DataTableColumn } from '../../components/ui/DataTable';
import ScrollX from '../../components/ui/ScrollX';
import ExpandDialog from '../../components/ui/ExpandDialog';
import ArrowLink from '../../components/ui/ArrowLink';
import { CARD_NOTE, EXPAND_DIALOG_WIDTH } from '../../styles';
import { useFetchJson } from '../../hooks/useFetchJson';
import { PHONE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { useMcpFiguresReadReport } from '../McpPageLayout';
import { CHART_PANEL_PADDED } from '../pageStyles';
import { PARAGRAPH, TT, clientName } from './mcpShared';
import PageLoadState from '../../components/ui/PageLoadState';

/** CIV-5532: the MCP Analytics page's Calls section (per app, per version, and the tools scatter), split out of McpDocsPage. */

const CL = C.calls;
/** CIV-4622: an app's friendly name with its raw client name beside it, muted; a client with no friendly name shows just the raw one. */
function clientCell(t: McpCallTotal) {
  const name = clientName(t.key);
  return t.key != null && name !== t.key && t.key !== MCP_CHECKS_KEY && t.key !== MCP_OTHER_APPS_KEY && t.key !== MCP_UNKNOWN_APP_KEY ? <span title={t.key}>{name}</span> : name;
}
/** CIV-4222: every call, hosted and local together, per app and per tool (slowest on average first). */
/**
 * CIV-4928 (Ryan: "a graph w the top 10 or smth in a scatter plot format"); CIV-5978 (Ryan: "Thi could be shorter and also
 * dynamic - why is it 6? should it be tools with more than x calls in the timeframe the page uses?"): every tool with at least
 * MCP_TOOL_CHART_MIN_CALLS calls in the page's days (`days`; all time when the totals aren't windowed), half its old height.
 */
const TOOL_CHART_HEIGHT = 190;

/** CIV-7289: `onPage` (Analytics), the link goes to the Tools page and the full table is on the page, so there is no popup. */
function ToolScatter({ tools, columns, days, onPage }: { tools: McpCallTotal[]; columns: DataTableColumn<McpCallTotal>[]; days: number | null; onPage: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  // CIV-6955: on a phone a dot's popup doesn't fit in the short chart, so there it keeps the chart's own height.
  const phone = useMediaQuery(PHONE_MEDIA_QUERY);
  const min = MCP_TOOL_CHART_MIN_CALLS;
  const shown = tools.filter(t => t.calls >= min).sort((a, b) => b.calls - a.calls);
  const title = days == null ? CL.toolsWithCallsAllTime(min) : CL.toolsWithCalls(min, days);
  const rate = (t: McpCallTotal) => percentText(t.calls ? t.errors / t.calls : 0);
  return (
    // CIV-4927 (Ryan: "should this have some sort of background even remotely"): on the panel the Analytics page's charts sit on.
    <div className={CHART_PANEL_PADDED}>
      {/* CIV-4927 (Ryan: "This can be a text link beside this or smth too"; "all 30 tools could be better aligned"): the heading
          left and its link right on one baseline, at the heading's size, as the agency page's "See all" header sits. */}
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className={CARD_NOTE}>{title}</p>
        {/* CIV-7289 (Ryan: "thi sleads to a popup panel instead of the tools page"). */}
        {onPage
          ? <ArrowLink href={MCP_TOOLS_PATH} tone="inline" size="xs">{CL.allTools(tools.length)}</ArrowLink>
          : <ArrowLink as="button" tone="inline" size="xs" onClick={() => setOpen(true)}>{CL.allTools(tools.length)}</ArrowLink>}
      </div>
      {shown.length ? (
        <ScatterPlot
          label={title}
          xTitle={CL.calls}
          yTitle={CL.average}
          formatX={v => countText(v)}
          formatY={v => CL.ms(v)}
          formatXEnd={v => CL.callsTick(countText(v))}
          yMin={0}
          labelDots
          labelOnly={toolsToName(shown)}
          xLog
          height={phone ? undefined : TOOL_CHART_HEIGHT}
          points={shown.map(t => ({ key: t.key ?? '', label: t.key ?? '', x: t.calls, y: t.averageMs, sentence: CL.toolDot(t.calls, CL.ms(t.averageMs), rate(t)), note: TOOL_SUMMARIES[t.key ?? ''] }))}
        />
      ) : <p className={CARD_NOTE}>{days == null ? CL.noToolsWithCallsAllTime(min) : CL.noToolsWithCalls(min, days)}</p>}
      {open && (
        <ExpandDialog title={CL.allTools(tools.length)} ariaLabel={CL.allTools(tools.length)} closeLabel={closeLabel(CL.allTools(tools.length))} onClose={close} width={EXPAND_DIALOG_WIDTH}>
          <div className="mt-4"><ScrollX><DataTable layout="page" columns={columns} rows={tools} rowKey={t => t.key ?? ''} caption={CL.tool} /></ScrollX></div>
        </ExpandDialog>
      )}
    </div>
  );
}

/** CIV-5775: `hostedOnly` leaves this Mac's local log out of every table (Analytics: people on External links only). */
/** CIV-5978: `days`, the page's day choice: the tools chart counts those days only. */
/** CIV-7289: `toolsOnPage` (Analytics), every tool's figures are a table on the page, under the chart. */
export function Calls({ include = MCP_INCLUDES, hostedOnly = false, days, toolsOnPage = false }: { include?: readonly McpInclude[]; hostedOnly?: boolean; days?: number; toolsOnPage?: boolean }) {
  const load = useFetchJson(`${MCP_TESTERS_API_URL}?calls=1`, d => d as McpCallsResponse);
  const windowed = useFetchJson(days ? `${MCP_TESTERS_API_URL}?calls=1&since=${encodeURIComponent(usageWindowStartIso(days))}` : null, d => d as McpCallsResponse);
  // CIV-6102: tell the page when these figures were read, once they are usable (the windowed chart read counts too).
  const readAts = [
    load.state === 'ready' && load.data && (load.data.hosted || load.data.local) ? load.readAt : null,
    windowed.state === 'ready' && windowed.data?.since ? windowed.readAt : null,
  ];
  const reportReadAt = useMcpFiguresReadReport();
  useEffect(() => { readAts.forEach(r => { if (r) reportReadAt(r); }); }, [readAts.join(','), reportReadAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState<'app' | 'version'>('app');
  const [allVersions, setAllVersions] = useState(false);
  const [openVersion, setOpenVersion] = useState<string | null>(null);
  if (load.state === 'loading') return <PageLoadState state="loading" what="calls" loading={C.testers.loading} onRetry={load.retry} />;
  const res = load.data;
  if (!res || (!res.hosted && !res.local)) return <PageLoadState state="error" what="calls" failed={CL.unavailable} onRetry={load.retry} />;
  const groups = [...(res.hosted ?? []), ...(hostedOnly ? [] : res.local ?? [])].filter(g => included(include, g.tags));
  const hostedNotSplit = (res.hosted ?? []).some(g => g.tags == null);
  if (!groups.length) return <p className={PARAGRAPH}>{CL.none}</p>;
  const rate = (t: McpCallTotal) => percentText(t.calls ? t.errors / t.calls : 0);
  // CIV-5501: the App and Version tabs share their figure columns; every figure sits at the page's one shared width.
  const totalColumns: DataTableColumn<McpCallTotal>[] = [
    { key: 'calls', header: CL.calls, cell: (t: McpCallTotal) => countText(t.calls) },
    { key: 'errors', header: CL.errors, cell: (t: McpCallTotal) => countText(t.errors) },
    { key: 'rate', header: CL.errorRate, cell: rate },
    { key: 'badInput', header: CL.badInput, cell: (t: McpCallTotal) => countText(t.badInput) },
  ].map(figureColumn);
  const appColumns: DataTableColumn<McpCallTotal>[] = [
    nameColumn({ key: 'app', header: CL.app, rowHeader: true, className: 'font-normal', cell: clientCell }),
    ...totalColumns,
  ];
  // CIV-5773 (Ryan: "we still have the same versionmultiple times omfg"): one row per version from the hosted calls only,
  // newest first, its builds folded inside (open a row to list them); the latest MCP_VERSIONS_SHOWN, then "Show all versions".
  const hostedGroups = (res.hosted ?? []).filter(g => included(include, g.tags));
  const versions = hostedVersionRows(hostedGroups, res.builtOn ?? {});
  const localCalls = (hostedOnly ? [] : res.local ?? []).filter(g => included(include, g.tags)).reduce((n, g) => n + Number(g.calls), 0);
  const dateCell = (built: string | null) => (built ? shortDate(built) ?? MISSING_VALUE : MISSING_VALUE);
  const versionColumns: DataTableColumn<McpVersionRow>[] = [
    nameColumn({ key: 'version', header: TT.version, rowHeader: true, className: 'font-normal', cell: t => (
      <button type="button" className="text-left hover:underline" aria-expanded={openVersion === (t.key ?? '')} onClick={() => setOpenVersion(o => (o === (t.key ?? '') ? null : t.key ?? ''))}>
        {t.key ?? CL.beforeVersion} <span className="text-[var(--text-dim)]">· {CL.builds(t.builds.length)}</span>
      </button>
    ) }),
    // CIV-5498: the build date (the newest build's), on one line (CIV-5773).
    figureColumn({ key: 'built', header: CL.buildDate, className: 'whitespace-nowrap', cell: (t: McpVersionRow) => dateCell(t.built) }),
    ...(totalColumns as unknown as DataTableColumn<McpVersionRow>[]),
  ];
  const buildList = (t: McpVersionRow) => openVersion === (t.key ?? '') && (
    <ul className="m-0 list-none p-0 text-sm text-[var(--text-muted)]">
      {t.builds.map(b => <li key={b.key ?? ''}><span className="whitespace-nowrap">{b.key ?? CL.beforeVersion}</span> · <span className="whitespace-nowrap">{dateCell(b.built)}</span> · {countText(b.calls)} {CL.calls.toLowerCase()}</li>)}
    </ul>
  );
  const toolColumns: DataTableColumn<McpCallTotal>[] = [
    nameColumn({ key: 'tool', header: CL.tool, rowHeader: true, className: 'font-normal', cell: t => t.key }),
    ...[
      { key: 'calls', header: CL.calls, cell: (t: McpCallTotal) => countText(t.calls) },
      { key: 'rate', header: CL.errorRate, cell: rate },
      { key: 'badInput', header: CL.badInput, cell: (t: McpCallTotal) => countText(t.badInput) },
      { key: 'average', header: CL.average, cell: (t: McpCallTotal) => CL.ms(t.averageMs) },
      { key: 'slowest', header: CL.slowest, cell: (t: McpCallTotal) => CL.ms(t.maxMs) },
    ].map(figureColumn),
  ];
  const byTool = callTotals(groups, 'tool').sort((a, b) => b.averageMs - a.averageMs);
  // CIV-5978: the chart's tools over the page's days, once the windowed totals are in and cover them; until then all time.
  const win = windowed.state !== 'loading' && windowed.data?.since ? windowed.data : null;
  const chartTools = win ? callTotals([...(win.hosted ?? []), ...(hostedOnly ? [] : win.local ?? [])].filter(g => included(include, g.tags)), 'tool') : byTool;
  return (
    <>
      <p className={PARAGRAPH}>{hostedOnly ? CL.introHosted : CL.intro}</p>
      {!res.hosted && <p className={PARAGRAPH}>{CL.partial('hosted')}</p>}
      {!res.local && !hostedOnly && <p className={PARAGRAPH}>{CL.partial('local')}</p>}
      {hostedNotSplit && <p className={PARAGRAPH}>{C.include.notSplit}</p>}
      <Tabs label={CL.tabsLabel} value={view} onChange={setView} options={[['app', CL.tabs.app], ['version', CL.tabs.version]] as const} />
      <div className="mt-4"><ScrollX>
        {view === 'app' && <DataTable layout="page" columns={appColumns} rows={withOtherApps(callTotals(groups.map(g => ({ ...g, client: mcpClientKey(g.client) })), 'client'))} rowKey={t => t.key ?? ''} caption={CL.app} />}
        {view === 'version' && <DataTable layout="page" columns={versionColumns} rows={allVersions ? versions : versions.slice(0, MCP_VERSIONS_SHOWN)} rowKey={t => t.key ?? ''} caption={TT.version} rowDetail={buildList} />}
      </ScrollX></div>
      {view === 'version' && (
        <>
          {versions.length > MCP_VERSIONS_SHOWN && <p className="mt-3"><button type="button" className="text-sm text-[var(--accent)] hover:underline" onClick={() => setAllVersions(a => !a)}>{allVersions ? CL.showFewerVersions : CL.showAllVersions}</button></p>}
          <p className={PARAGRAPH}>{CL.hostedOnly}{localCalls > 0 ? ` ${CL.localTotal(countText(localCalls))}` : ''}</p>
        </>
      )}
      {/* CIV-4928 (Ryan: "a graph w the top 10 or smth in a scatter plot format then u can click to see the full list in a popup"):
          the tools as dots, calls across and average time up; the full table opens in the shared dialog. */}
      <div className="mt-6"><ToolScatter tools={chartTools} columns={toolColumns} days={win ? days ?? null : null} onPage={toolsOnPage} /></div>
      {/* CIV-7289 (Ryan: "should tool analytics be on the analytic page then"): the popup's table, most-called first. */}
      {toolsOnPage && (
        <div className="mt-6"><ScrollX><DataTable layout="page" columns={toolColumns} rows={[...chartTools].sort((a, b) => b.calls - a.calls)} rowKey={t => t.key ?? ''} caption={CL.tool} /></ScrollX></div>
      )}
    </>
  );
}
