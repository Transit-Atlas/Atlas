/**
 * CIV-5774 (Ryan, 2026-12-14: "we need to split up not only the MCP but all the analytics page(s) into internal and external
 * somehow"): every analytics page shows External and Internal apart, one at a time, never added together. This is the one
 * rule for what is Internal:
 * - an MCP call from a link of kind Internal (MCP_LINK_KIND_KEPT, set on /internal/mcp);
 * - every call in the local server's log, and every test round;
 * - a site visit from this machine or the local network, or from a browser marked ?atlas_internal=1 (shared/internalTest.ts).
 * Everything else is External. Automation (a script or job) is a tag on top, not a third group: an automated call is still
 * External or Internal by its link.
 */
import { HEADER_TAG_INTERNAL } from './siteMode.ts';
import { MCP_LINK_KIND_KEPT } from './mcpLinks.ts';

export const TRAFFIC_GROUPS = ['external', 'internal'] as const;
export type TrafficGroup = typeof TRAFFIC_GROUPS[number];
/** External to start (CIV-5502's default). */
export const TRAFFIC_GROUP_DEFAULT: TrafficGroup = 'external';
/** CIV-4927 (Ryan: "rename Outside tester to External"); Internal is the site's own Internal tag. */
export const TRAFFIC_GROUP_LABELS: Record<TrafficGroup, string> = { external: 'External', internal: HEADER_TAG_INTERNAL };

/** A hosted MCP link's group, from its kind. A deleted link (no kind) counts as External, the default kind's group. */
export const trafficGroupOfLinkKind = (kind: string | null | undefined): TrafficGroup => (kind === MCP_LINK_KIND_KEPT ? 'internal' : 'external');
/** The local server's log and the test rounds are always ours. */
export const LOCAL_LOG_GROUP: TrafficGroup = 'internal';
/** A site visit's group: `local` is shared/internalTest's isLocalHost, `marked` its ?atlas_internal=1 marker. */
export const trafficGroupOfVisit = ({ local, marked }: { local: boolean; marked: boolean }): TrafficGroup => (local || marked ? 'internal' : 'external');
