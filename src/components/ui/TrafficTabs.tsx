import { useState, type ReactNode } from 'react';
import Tabs from './Tabs';
import { TRAFFIC_GROUP_DEFAULT, TRAFFIC_GROUP_LABELS, TRAFFIC_GROUPS, type TrafficGroup } from '../../../shared/trafficGroup';

/** The tabs' own name, for screen readers. */
const TRAFFIC_TABS_LABEL = 'Whose traffic';

/**
 * CIV-5774 (Ryan, 2026-12-14: "we need to split up not only the MCP but all the analytics page(s) into internal and external
 * somehow"): the one External / Internal switch every analytics page shows at its top. One group at a time, so no figure ever
 * adds the two together; what counts as Internal is shared/trafficGroup's rule. Guard: trafficSplit-5774.
 */
export function useTrafficGroup(): { group: TrafficGroup; tabs: ReactNode } {
  const [group, setGroup] = useState<TrafficGroup>(TRAFFIC_GROUP_DEFAULT);
  const tabs = <Tabs label={TRAFFIC_TABS_LABEL} options={TRAFFIC_GROUPS.map(g => [g, TRAFFIC_GROUP_LABELS[g]] as const)} value={group} onChange={setGroup} />;
  return { group, tabs };
}
