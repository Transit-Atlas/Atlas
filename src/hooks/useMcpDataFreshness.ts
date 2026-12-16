/**
 * CIV-4892: each MCP data row's freshness for the MCP page's How current dots, read once when the page opens. Schedules:
 * whether today's release is ready (checkMcpRelease, as the MCP checks it). Live now: each Live agency's newest reading
 * from the cloud recorder's network count. Live past: each analysed agency's newest analysed day from its agency file.
 */
import { useEffect, useState } from 'react';
import { R2_PUBLIC_URL } from '../../shared/config';
import { checkMcpRelease } from '../../shared/mcpRelease';
import { liveCloudNetworkCountUrl } from '../../shared/liveCloud';
import { LIVE_AGENCY_SLUGS } from '../../shared/livePollingConfig';
import { LIVE_ANALYSE_ALL_ROUTES } from '../../shared/rules/live';
import { liveNowFreshness, livePastFreshness, schedulesFreshness } from '../../shared/liveFreshness';
import type { LiveStatus } from '../../shared/liveStatus';
import type { AgencySummary } from '../../shared/liveAgency';
import { liveAgencyDataUrl } from '../lib/liveReportData';
import { liveRead } from '../lib/liveCloudFetch';

export type McpDataFreshness = Record<'schedules' | 'liveNow' | 'livePast', LiveStatus | null>;

const ANALYSED_AGENCIES: readonly string[] = [...LIVE_ANALYSE_ALL_ROUTES];

async function newestReadingSec(slug: string): Promise<{ slug: string; newestSec: number | null; failed: boolean }> {
  try {
    const res = await fetch(liveCloudNetworkCountUrl(slug));
    const body = res.ok ? (await res.json()) as { at?: number } : null;
    return { slug, newestSec: typeof body?.at === 'number' ? body.at : null, failed: !res.ok };
  } catch { return { slug, newestSec: null, failed: true }; }
}

async function newestAnalysedDay(slug: string): Promise<string | null> {
  try {
    const res = await liveRead(liveAgencyDataUrl(slug));
    if (!res.ok) return null;
    const body = await res.json() as { summary?: AgencySummary } & Partial<AgencySummary>;
    const dates = (body.summary ?? body).weekly?.thisWeek.dates ?? [];
    return dates.length ? [...dates].sort()[dates.length - 1] : null;
  } catch { return null; }
}

export function useMcpDataFreshness(onReadAt?: (iso: string) => void): McpDataFreshness {
  const [state, setState] = useState<McpDataFreshness>({ schedules: null, liveNow: null, livePast: null });
  useEffect(() => {
    let live = true;
    const set = (patch: Partial<McpDataFreshness>) => { if (live) setState(s => ({ ...s, ...patch })); };
    // CIV-6102: each read (answered or failed) is a reading the page shows; report when it lands.
    const read = () => { if (live) onReadAt?.(new Date().toISOString()); };
    checkMcpRelease(R2_PUBLIC_URL).then(c => { set({ schedules: schedulesFreshness(c.kind === 'ready') }); read(); }, () => { set({ schedules: schedulesFreshness(false) }); read(); });
    Promise.all(LIVE_AGENCY_SLUGS.map(newestReadingSec)).then(feeds => { set({ liveNow: liveNowFreshness(feeds, Date.now() / 1000) }); read(); });
    Promise.all(ANALYSED_AGENCIES.map(newestAnalysedDay)).then(days => { set({ livePast: livePastFreshness(days, Date.now()) }); read(); });
    return () => { live = false; };
  }, [onReadAt]);
  return state;
}
