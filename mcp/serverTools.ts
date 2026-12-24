/**
 * CIV-4239: the one tool list both MCP servers answer from, the local one (mcp/atlas-mcp.ts) and the hosted one
 * (workers/atlas-mcp/src/index.ts): the shared schedule tools plus Live now, on-demand, night and coverage, each with the
 * schedule warning. Each server adds only its own extras on top (the hosted one's request-more tool and Live switch).
 */
import { TOOLS, handlers as scheduleHandlers } from './tools';
import { liveNowHandlers } from './liveNowTools';
import { onDemandHandlers } from './onDemandTools';
import { nightHandlers } from './nightTools';
import { coverageHandlers } from './coverageTools';
import { withScheduleWarning } from './toolHelpers';
import { withArgumentChecks } from './argumentCheck';
import { withSharedNamesSettled } from './sharedRouteName';

/** Every tool both servers answer, by name. */
export const serverHandlers = withArgumentChecks(withSharedNamesSettled(withScheduleWarning({ ...scheduleHandlers, ...liveNowHandlers, ...onDemandHandlers, ...nightHandlers, ...coverageHandlers })), TOOLS);

/** The tools both servers list, in tools.ts's order. */
export const SERVER_TOOLS = TOOLS.filter(t => t.name in serverHandlers);
