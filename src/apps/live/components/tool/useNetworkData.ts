import { useEffect, useMemo, useState } from 'react';
import type { DashboardBand, LiveDashboardResponse, LiveV3 } from '../../../../../shared/liveDashboard';
import { liveNetworkRoutes, type LiveNetworkFigures, type LiveNetworkLines } from '../../../../../shared/liveNetworkFile';
import { LIVE_WHOLE_FILES_MAX } from '../../../../../shared/rules/live';
import { fetchLiveDashboard } from '../../../../lib/liveDashboardFetch';
import { liveCloudFetch } from '../../../../lib/liveCloudFetch';

export type ReadyRoute = Extract<LiveDashboardResponse, { status: 'ready' }>;

/** One of the network's files, or null when the agency has none (a build from before them) or it can't be read. */
const readNetwork = <T extends { v: 1 }>(params: Record<string, string>): Promise<T | null> => liveCloudFetch('network', params)
  .then(r => (r.ok ? r.json() as Promise<Partial<T>> : null))
  .then(d => (d?.v === 1 ? d as T : null))
  .catch(() => null);

const NO_ROUTES: ReadonlyMap<string, LiveV3> = new Map();

/**
 * Every analysed route as the network page draws it. CIV-6170: the lines in one file when the page opens, and one part of the
 * day's figures in another once a measure needs them (`figures`), never each route's whole file: with every TTC route analysed
 * that was about 28 MB to download. Opening a route loads its own file (useLiveDashboard). A build from before these files
 * still reads the routes' own, for at most LIVE_WHOLE_FILES_MAX of them. `done`: everything there is to draw has arrived.
 */
export default function useNetworkData(agency: string, routes: readonly string[], band: DashboardBand, figures: boolean): { network: ReadonlyMap<string, LiveV3>; done: boolean } {
  const [lines, setLines] = useState<{ agency: string; file: LiveNetworkLines | null } | null>(null);
  const [picked, setPicked] = useState<{ key: string; file: LiveNetworkFigures | null } | null>(null);
  const [whole, setWhole] = useState<{ key: string; routes: Map<string, LiveV3>; left: number } | null>(null);
  useEffect(() => {
    let live = true;
    void readNetwork<LiveNetworkLines>({ agency }).then(file => { if (live) setLines({ agency, file }); });
    return () => { live = false; };
  }, [agency]);
  const here = lines?.agency === agency ? lines : null;
  const figuresKey = here?.file && figures ? `${agency}|${band}` : null;
  useEffect(() => {
    if (!figuresKey) return;
    let live = true;
    void readNetwork<LiveNetworkFigures>({ agency, band }).then(file => { if (live) setPicked({ key: figuresKey, file }); });
    return () => { live = false; };
  }, [figuresKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const wholeKey = here && !here.file && routes.length <= LIVE_WHOLE_FILES_MAX ? `${agency}|${routes.join(',')}` : null;
  useEffect(() => {
    if (!wholeKey) return;
    let live = true;
    setWhole({ key: wholeKey, routes: new Map(), left: routes.length });
    for (const r of routes) {
      void fetchLiveDashboard(agency, r).catch(() => null).then(body => {
        if (live) setWhole(prev => prev && { ...prev, left: prev.left - 1, routes: body?.status === 'ready' && body.v3 ? new Map(prev.routes).set(r, body.v3) : prev.routes });
      });
    }
    return () => { live = false; };
  }, [wholeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownFigures = figuresKey && picked?.key === figuresKey ? picked.file : null;
  const network = useMemo(() => {
    if (here?.file) return liveNetworkRoutes(here.file, band, shownFigures);
    return wholeKey && whole?.key === wholeKey ? whole.routes : NO_ROUTES;
  }, [here, band, shownFigures, wholeKey, whole]);
  return { network, done: here != null && (here.file != null || !wholeKey || (whole?.key === wholeKey && whole.left === 0)) };
}
