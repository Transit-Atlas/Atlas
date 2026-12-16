import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { MCP_INCLUDES, usageDaysFor, type McpInclude } from '../../../shared/mcpInclude';
import { overviewFigures, type McpOverviewResponse, type McpOverviewTotals } from '../../../shared/mcpOverview';
import { MCP_TESTERS_API_URL, MCP_USAGE_DAY_CHOICES, type McpUsageDayChoice, type McpUsageResponse } from '../../../shared/mcpTesters';
import { shortDate } from '../../../shared/dateText';
import { countText, decimalText, percentText } from '../../../shared/numberText';
import { MISSING_VALUE } from '../../../shared/missingValue';
import FigureTile, { changeLine, FigureGrid, type SparkDay } from '../../components/ui/FigureTile';
import PillGroup from '../../components/ui/PillGroup';
import { PARAGRAPH } from './mcpShared';
import { useUsageDays } from './McpUsage';
import { useFetchJson } from '../../hooks/useFetchJson';

const O = C.overview;
const U = C.usage;
/** Calls per question to one decimal ("3.4"); none without a question. */
const perQuestionText = (t: McpOverviewTotals) => (t.questions > 0 ? decimalText(t.perQuestion, 1) : MISSING_VALUE);

/**
 * CIV-5591 (Ryan, 2026-12-14, on the site usage page's Overview tiles: "This is good - should we add smth like this to the mcp
 * page at the top too"): the same tiles at the top of Usage, from the hosted call log (`?overview`), for the links Include
 * picks. Until the hosted server has the route (its daily deploy), or while it can't be read, no tiles show: this says why
 * when the server can't be read at all.
 *
 * Questions and Calls used to appear twice in this section, as plain tiles here and again as per-day charts below them.
 * Now each is one tile with its sparkline (from `?usage`, counted as before: usageDaysFor over the links Include picks),
 * and the one 7/14/28 day choice at the top of the section sets every tile's period (overviewFigures at those days, so
 * what is counted does not change). Each tile keeps its change against the days before, or its share.
 */
type TileKey = keyof McpOverviewTotals;
/** The combined page's order; CIV-5775's Analytics puts Questions first and Calls on the second row (ANALYTICS_PAGES.md). */
export const OVERVIEW_ORDER_COMBINED: { top: readonly TileKey[]; bottom: readonly TileKey[] } = { top: ['links', 'questions', 'calls'], bottom: ['perQuestion', 'returning'] };
export const OVERVIEW_ORDER_ANALYTICS: { top: readonly TileKey[]; bottom: readonly TileKey[] } = { top: ['questions', 'links', 'returning'], bottom: ['perQuestion', 'calls'] };

export function Overview({ include = MCP_INCLUDES, who, order = OVERVIEW_ORDER_COMBINED, days: givenDays, onDays }: { include?: readonly McpInclude[]; who?: string; order?: typeof OVERVIEW_ORDER_COMBINED; days?: McpUsageDayChoice; onDays?: (days: McpUsageDayChoice) => void }) {
  const load = useFetchJson(`${MCP_TESTERS_API_URL}?overview=1`, d => d as McpOverviewResponse);
  const usageLoad = useFetchJson(`${MCP_TESTERS_API_URL}?usage=1`, d => d as McpUsageResponse);
  const [ownDays, setOwnDays] = useUsageDays();
  const days = givenDays ?? ownDays;
  const setDays = onDays ?? setOwnDays;
  if (load.state === 'loading') return null; // The pages below say it's loading
  const data = load.data;
  if (!data?.available || !Array.isArray(data.rows)) return <p className={PARAGRAPH}>{O.unavailable}</p>;
  const f = overviewFigures(data, include, days);
  const usageData = usageLoad.data;
  const usage = usageData != null && usageData.available ? usageData : null;
  const usageDays = usage ? usageDaysFor(usage, include).slice(-days) : [];
  const sparkline = (key: 'questions' | 'calls') => usageDays.length
    ? { days: usageDays.map(d => ({ date: d.date, value: d[key] })), dayText: (d: SparkDay) => C.testers.linkUsage.day(shortDate(d.date) ?? d.date, d.value) }
    : undefined;
  const tile = (k: TileKey) => (k === 'perQuestion'
    ? <FigureTile key={k} name={O.totals.perQuestion} value={perQuestionText(f.main)} note={changeLine(f.main.perQuestion, f.previous.perQuestion, f.days)} />
    : k === 'returning'
      ? <FigureTile key={k} name={O.totals.returning} value={countText(f.main.returning)} note={O.returningShare(percentText(f.main.links > 0 ? f.main.returning / f.main.links : 0))} />
      : <FigureTile key={k} name={O.totals[k]} value={countText(f.main[k])} note={changeLine(f.main[k], f.previous[k], f.days)}
          sparkline={k === 'questions' || k === 'calls' ? sparkline(k) : undefined} />);
  return (
    <>
      <p className={PARAGRAPH}>{who ? O.introFor(f.days, who) : O.intro(f.days)}</p>
      <div className="mt-4 flex">
        <PillGroup outlined label={U.daysLabel} value={days} onChange={setDays} options={MCP_USAGE_DAY_CHOICES.map(d => [d, U.days(d)] as const)} />
      </div>
      <FigureGrid tiles={[...order.top, ...order.bottom].map(tile)} />
      {usage && !usage.complete && <p className={PARAGRAPH}>{U.partial}</p>}
      {usage && !usage.byTags && <p className={PARAGRAPH}>{C.include.notSplit}</p>}
    </>
  );
}
