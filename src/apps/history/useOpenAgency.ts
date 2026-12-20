import { useState, useEffect, useMemo } from 'react';
import { groupHistoryAgencies } from '../../utils/historyGroups';
import { loadHistoryAgencyV2, loadHistoryShapesV2 } from '../../utils/historyV2Loader';
import { type HistoryShapesFile } from '../../../shared/historyV2Reader';
import type { AgencyHistory, RouteSnapshot } from './types';
import { withUsableSnapshots } from './historySnapshots';

export interface OpenAgencyState {
  slug: string;
  agency: AgencyHistory | null;
  shapes: Map<string, HistoryShapesFile | null>;
}

export function useOpenAgency({ selectedSlug, historyData, membersOf, catalogBySlug }: {
  selectedSlug: string | null;
  historyData: AgencyHistory[] | null;
  membersOf: Map<string, string[]>;
  catalogBySlug: Map<string, { parentAgency?: string }>;
}) {
  // The open agency, validated by the v2 reader (one result for the panel, slider and map, #1028
  // batch A). In fixture mode the agency file carries only routes, so the name, region and centre
  // come from the History list. A file that fails to parse shows an error, never partial data.
  const [openAgency, setOpenAgency] = useState<OpenAgencyState | null>(null);
  useEffect(() => {
    if (!selectedSlug || historyData === null) { setOpenAgency(null); return; }
    let cancelled = false;
    const slug = selectedSlug;
    // A parent agency (CIV-1963) loads each of its feeds and merges them; any other agency is its one feed.
    const members = membersOf.get(slug) ?? [slug];
    // The per-year shapes file loads with it (CIV-456). Without one (not published, or unreadable)
    // the year's routes draw on today's map lines; that isn't an error.
    Promise.all(members.map(m => Promise.all([loadHistoryAgencyV2<RouteSnapshot>(m), loadHistoryShapesV2(m)]))).then(loaded => {
      if (cancelled) return;
      const shapes = new Map(members.map((m, i) => [m, loaded[i][1].ok ? loaded[i][1].value : null] as const));
      // Any member feed that failed to read fails the whole agency, as above: the error panel, never a
      // parent agency silently missing the routes of the feed that could not be read.
      if (loaded.some(([result]) => !result.ok)) { setOpenAgency({ slug, agency: null, shapes }); return; }
      const read = members.flatMap((m, i) => {
        const result = loaded[i][0];
        if (!result.ok) return [];
        const base = historyData.find(a => a.slug === m);
        return [withUsableSnapshots({ ...base, ...result.value, slug: m, name: base?.name ?? m, region: base?.region ?? '', center: base?.center } as AgencyHistory)];
      });
      if (read.length === 0) { setOpenAgency({ slug, agency: null, shapes }); return; }
      const agency = members.length > 1 ? groupHistoryAgencies(read, m => catalogBySlug.get(m)?.parentAgency)[0].agency : read[0];
      setOpenAgency({ slug, agency, shapes });
    });
    return () => { cancelled = true; };
  }, [selectedSlug, historyData, membersOf, catalogBySlug]);
  const openAgencyHistory = openAgency?.slug === selectedSlug ? openAgency.agency : null;
  const openAgencyShapes = useMemo(() => {
    if (!openAgency || openAgency.slug !== selectedSlug) return null;
    const { shapes, slug } = openAgency;
    // One feed: its file. A parent: each snapshot's line from its own feed's file.
    return shapes.size > 1 ? (m: string | undefined) => (m ? shapes.get(m) ?? null : null) : shapes.get(slug) ?? [...shapes.values()][0] ?? null;
  }, [openAgency, selectedSlug]);
  const openAgencyFailed = openAgency?.slug === selectedSlug && openAgency.agency === null;
  return { openAgency, openAgencyHistory, openAgencyShapes, openAgencyFailed };
}
