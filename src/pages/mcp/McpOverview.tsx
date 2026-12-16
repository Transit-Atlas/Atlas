import { ANALYTICS_COPY as A } from '../../../shared/analyticsReport';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { MCP_INCLUDES, type McpInclude } from '../../../shared/mcpInclude';
import { overviewFigures, type McpOverviewResponse, type McpOverviewTotals } from '../../../shared/mcpOverview';
import { MCP_TESTERS_API_URL } from '../../../shared/mcpTesters';
import { countText, decimalText, percentText } from '../../../shared/numberText';
import { MISSING_VALUE } from '../../../shared/missingValue';
import FigureTile, { changeLine, FigureTiles } from '../../components/ui/FigureTile';
import { PARAGRAPH } from './mcpShared';
import { useEffect } from 'react';
import { useFetchJson } from '../../hooks/useFetchJson';
import { useMcpFiguresReadReport } from '../McpPageLayout';

const O = C.overview;
/** Calls per question to one decimal ("3.4"); none without a question. */
const perQuestionText = (t: McpOverviewTotals) => (t.questions > 0 ? decimalText(t.perQuestion, 1) : MISSING_VALUE);

/**
 * CIV-5591 (Ryan, 2026-12-14, of the site usage page's Overview tiles: "This is good - should we add smth like this to the mcp
 * page at the top too"): the same tiles at the top of Usage, from the hosted call log (`?overview`), for the links Include
 * picks. Until the hosted server has the route (its daily deploy), or while it can't be read, no tiles show: Usage below
 * says why when the server can't be read at all.
 */
type TileKey = keyof McpOverviewTotals;
/** The combined page's order; CIV-5775's Analytics puts Questions first and Calls on the second row (ANALYTICS_PAGES.md). */
export const OVERVIEW_ORDER_COMBINED: { top: readonly TileKey[]; bottom: readonly TileKey[] } = { top: ['links', 'questions', 'calls'], bottom: ['perQuestion', 'returning'] };
export const OVERVIEW_ORDER_ANALYTICS: { top: readonly TileKey[]; bottom: readonly TileKey[] } = { top: ['questions', 'links', 'returning'], bottom: ['perQuestion', 'calls'] };

export function Overview({ include = MCP_INCLUDES, who, order = OVERVIEW_ORDER_COMBINED }: { include?: readonly McpInclude[]; who?: string; order?: typeof OVERVIEW_ORDER_COMBINED }) {
  const load = useFetchJson(`${MCP_TESTERS_API_URL}?overview=1`, d => d as McpOverviewResponse);
  // CIV-6102: tell the page when these figures were read, once they are usable.
  const readAt = load.state === 'ready' && load.data?.available && Array.isArray(load.data.rows) ? load.readAt : null;
  const reportReadAt = useMcpFiguresReadReport();
  useEffect(() => { if (readAt) reportReadAt(readAt); }, [readAt, reportReadAt]);
  if (load.state === 'loading') return null; // Usage, below, says it's loading
  const data = load.data;
  if (!data?.available || !Array.isArray(data.rows)) return <p className={PARAGRAPH}>{O.unavailable}</p>;
  const f = overviewFigures(data, include);
  const short = (text: string) => A.shorter(f.shorterDays, text);
  const tile = (k: TileKey) => (k === 'perQuestion'
    ? <FigureTile key={k} name={O.totals.perQuestion} value={perQuestionText(f.main)} shorter={short(perQuestionText(f.shorter))} note={changeLine(f.main.perQuestion, f.previous.perQuestion, f.days)} />
    : k === 'returning'
      ? <FigureTile key={k} name={O.totals.returning} value={countText(f.main.returning)} shorter={short(countText(f.shorter.returning))} note={O.returningShare(percentText(f.main.links > 0 ? f.main.returning / f.main.links : 0))} />
      : <FigureTile key={k} name={O.totals[k]} value={countText(f.main[k])} shorter={short(countText(f.shorter[k]))} note={changeLine(f.main[k], f.previous[k], f.days)} />);
  return (
    <>
    <p className={PARAGRAPH}>{who ? O.introFor(f.days, who) : O.intro(f.days)}</p>
    <FigureTiles top={order.top.map(tile)} bottom={<>{order.bottom.map(tile)}</>} />
    </>
  );
}
