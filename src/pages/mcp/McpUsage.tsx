import { useEffect, useState } from 'react';
import { shortDate } from '../../../shared/dateText';
import { MCP_TESTERS_API_URL, MCP_USAGE_DAY_CHOICES, MCP_USAGE_DAYS_DEFAULT, type McpUsageDayChoice, type McpUsageResponse } from '../../../shared/mcpTesters';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { MCP_INCLUDES, usageDaysFor, type McpInclude } from '../../../shared/mcpInclude';
import SparkTile from '../../components/charts/SparkTile';
import PillGroup from '../../components/ui/PillGroup';
import { useFetchJson } from '../../hooks/useFetchJson';
import { useMcpFiguresReadReport } from '../McpPageLayout';
import { PARAGRAPH } from './mcpShared';

const T = C.testers;
const U = C.usage;

/** Questions per day, all testers together, read through the local API (`?usage`), at the bottom of the page. */
/** CIV-5502: `include`, the groups the page's Include menu picks (every group when not given). */
/** CIV-5775: `who`, the one group of links a page shows (Analytics, Testing); the intro names it instead of the Include menu. */
/** CIV-5978: the page's one day choice, shared by the usage tiles and the tools chart. */
export const useUsageDays = () => useState<McpUsageDayChoice>(MCP_USAGE_DAYS_DEFAULT);

export function Usage({ include = MCP_INCLUDES, who, days: givenDays, onDays }: { include?: readonly McpInclude[]; who?: string; days?: McpUsageDayChoice; onDays?: (days: McpUsageDayChoice) => void }) {
  const load = useFetchJson(`${MCP_TESTERS_API_URL}?usage=1`, d => d as McpUsageResponse);
  // CIV-6102: tell the page when these figures were read, once they are usable.
  const readAt = load.state === 'ready' && load.data?.available ? load.readAt : null;
  const reportReadAt = useMcpFiguresReadReport();
  useEffect(() => { if (readAt) reportReadAt(readAt); }, [readAt, reportReadAt]);
  const [ownDays, setOwnDays] = useUsageDays();
  const days = givenDays ?? ownDays;
  const setDays = onDays ?? setOwnDays;
  if (load.state === 'loading') return <p className={PARAGRAPH}>{T.loading}</p>;
  const usage = load.data;
  if (!usage?.available) return <p className={PARAGRAPH}>{T.unavailable}</p>;
  if (!usage.days.length) return <p className={PARAGRAPH}>{U.none}</p>;
  const shown = usageDaysFor(usage, include).slice(-days);
  return (
    <>
      <p className={PARAGRAPH}>{who ? U.introFor(who) : U.intro}</p>
      <div className="mt-4 flex">
        <PillGroup outlined label={U.daysLabel} value={days} onChange={setDays} options={MCP_USAGE_DAY_CHOICES.map(d => [d, U.days(d)] as const)} />
      </div>
      {/* CIV-5526 (Ryan: "ngl this is ugly hsould we make it a sparkline instead", picked 1: "two sparklines side by side"):
          Questions and Calls as the shared SparkTile (CIV-5530's), each with its total over the days shown and the latest day. */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {([[T.questions, 'questions'], [T.calls, 'calls']] as const).map(([label, key]) => (
          <SparkTile key={key} label={label} days={shown.map(d => ({ date: d.date, value: d[key] }))} totalLabel={() => U.total(days)} latestLabel={T.linkUsage.latest}
            dayText={d => T.linkUsage.day(shortDate(d.date) ?? d.date, d.value)} />
        ))}
      </div>
      {!usage.complete && <p className={PARAGRAPH}>{U.partial}</p>}
      {!usage.byTags && <p className={PARAGRAPH}>{C.include.notSplit}</p>}
    </>
  );
}
