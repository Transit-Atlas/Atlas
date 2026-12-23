import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { MCP_INCLUDES, type McpInclude } from '../../../shared/mcpInclude';
import { overviewDaily, overviewFigures, type McpOverviewResponse, type McpOverviewTotals } from '../../../shared/mcpOverview';
import { MCP_TESTERS_API_URL, MCP_USAGE_DAY_CHOICES, type McpUsageDayChoice } from '../../../shared/mcpTesters';
import { shortDate } from '../../../shared/dateText';
import { countText, decimalText, percentText } from '../../../shared/numberText';
import { MISSING_VALUE } from '../../../shared/missingValue';
import FigureTile, { changeLine, FigureGrid, type SparkDay } from '../../components/ui/FigureTile';
import PillGroup from '../../components/ui/PillGroup';
import { PARAGRAPH } from './mcpShared';
import { useUsageDays } from './McpUsage';
import { useEffect } from 'react';
import { useFetchJson } from '../../hooks/useFetchJson';
import { useMcpFiguresReadReport } from '../McpPageLayout';
import PageLoadState from '../../components/ui/PageLoadState';

const O = C.overview;
const U = C.usage;
/** Calls per question to one decimal ("3.4"); none without a question. */
const perQuestionText = (t: McpOverviewTotals) => (t.questions > 0 ? decimalText(t.perQuestion, 1) : MISSING_VALUE);

/**
 * CIV-5591 (Ryan, 2026-12-14, on the site usage page's Overview tiles: "This is good - should we add smth like this to the mcp
 * page at the top too"): the same tiles at the top of Usage, from the hosted call log (`?overview`), for the page's
 * links. Until the hosted server has the route (its daily deploy), or while it can't be read, no tiles show: this says why
 * when the server can't be read at all.
 *
 * Questions and Calls used to appear twice in this section, as plain tiles here and again as per-day charts below them.
 * Now each is one tile with its sparkline (overviewDaily, from the same rows as the figures, so the bars add up to the number above them),
 * and the one 7/14/28 day choice at the top of the section sets every tile's period (overviewFigures at those days, so
 * what is counted does not change). Each tile keeps its change against the days before, or its share.
 */
type TileKey = keyof McpOverviewTotals;
/** Testing's order; CIV-5775's Analytics puts Questions first and Calls on the second row (ANALYTICS_PAGES.md). */
export const OVERVIEW_ORDER_TESTING: { top: readonly TileKey[]; bottom: readonly TileKey[] } = { top: ['links', 'questions', 'calls'], bottom: ['perQuestion', 'returning'] };
export const OVERVIEW_ORDER_ANALYTICS: { top: readonly TileKey[]; bottom: readonly TileKey[] } = { top: ['questions', 'links', 'returning'], bottom: ['perQuestion', 'calls'] };

export function Overview({ include = MCP_INCLUDES, who, order = OVERVIEW_ORDER_TESTING, days: givenDays, onDays }: { include?: readonly McpInclude[]; who: string; order?: typeof OVERVIEW_ORDER_TESTING; days?: McpUsageDayChoice; onDays?: (days: McpUsageDayChoice) => void }) {
  const load = useFetchJson(`${MCP_TESTERS_API_URL}?overview=1`, d => d as McpOverviewResponse);
  const [ownDays, setOwnDays] = useUsageDays();
  const days = givenDays ?? ownDays;
  const setDays = onDays ?? setOwnDays;
  // CIV-6102: tell the page when these figures were read, once they are usable.
  const readAt = load.state === 'ready' && load.data?.available && Array.isArray(load.data.rows) ? load.readAt : null;
  const reportReadAt = useMcpFiguresReadReport();
  useEffect(() => { if (readAt) reportReadAt(readAt); }, [readAt, reportReadAt]);
  if (load.state === 'loading') return <PageLoadState state="loading" what="usage" loading={C.testers.loading} onRetry={load.retry} />;
  const data = load.data;
  if (!data?.available || !Array.isArray(data.rows)) return <PageLoadState state="error" what="usage" failed={O.unavailable} onRetry={load.retry} />;
  const f = overviewFigures(data, include, days);
  const daily = overviewDaily(data, include, days);
  const sparkline = (key: 'questions' | 'calls') => ({ days: daily.map(d => ({ date: d.date, value: d[key] })), dayText: (d: SparkDay) => C.testers.linkUsage.day(shortDate(d.date) ?? d.date, d.value) });
  const tile = (k: TileKey) => (k === 'perQuestion'
    ? <FigureTile key={k} name={O.totals.perQuestion} value={perQuestionText(f.main)} note={changeLine(f.main.perQuestion, f.previous.perQuestion)} />
    : k === 'returning'
      ? <FigureTile key={k} name={O.totals.returning} value={countText(f.main.returning)} note={O.returningShare(percentText(f.main.links > 0 ? f.main.returning / f.main.links : 0))} />
      : <FigureTile key={k} name={O.totals[k]} value={countText(f.main[k])} note={changeLine(f.main[k], f.previous[k])}
          sparkline={k === 'questions' || k === 'calls' ? sparkline(k) : undefined} />);
  return (
    <>
      <p className={PARAGRAPH}>{O.introFor(f.days, who)}</p>
      <div className="mt-4 flex">
        <PillGroup outlined label={U.daysLabel} value={days} onChange={setDays} options={MCP_USAGE_DAY_CHOICES.map(d => [d, U.days(d)] as const)} />
      </div>
      <FigureGrid tiles={[...order.top, ...order.bottom].map(tile)} />
    </>
  );
}
