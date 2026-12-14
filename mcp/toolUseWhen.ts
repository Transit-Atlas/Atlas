/**
 * CIV-5541 (folds in Atlas-Internal#1718), Product's option 1 (manager's pick, 2026-12-14): Claude, Gemini web and ChatGPT
 * skipped Atlas for a plain transit question unless it was named. Apps pick tools by a description's first words (OpenAI's
 * metadata guide: "Use this when…"), so the tools plain questions need open with when to use them, in the words people ask in.
 * Product's text, as drafted on CIV-5541; mcpToolPickup-5541.test checks each lead is first.
 */
import { MCP_SERVER_TITLE } from '../shared/pageNames';

export const USE_WHEN: Readonly<Record<string, string>> = {
  route_frequency: 'Use this when someone asks how often a transit route runs or when its first and last trips are ("how often does TTC 504 run", "how frequent is the 36 bus on Sundays"). "How late does it run" can mean its last trip or how often it runs behind schedule: give the last trip from here and also call route_reliability.',
  stop_frequency: 'Use this when someone asks how often buses or trains come at a stop or station.',
  routes_at_frequency: "Use this when someone asks which of an agency's routes run every N minutes or better.",
  list_agencies: 'Use this when someone asks which transit agencies Atlas covers in a place, or to check an agency\'s name.',
  route_reliability: 'Use this when someone asks how late or reliable a route is, or how late it runs: call it even when the person may mean the last trip, and give both.',
  route_now: 'Use this when someone asks how a route is running right now or where its vehicles are.',
};

/** The server's own description (serverInfo.description, MCP 2025-11-25: what this implementation does). */
export const SERVER_DESCRIPTION = 'Public transit schedules for agencies across Canada and the US: how often routes and stops are served, first and last trips, trip times and schedule changes, and recorded lateness and bunching for the agencies Atlas records.';

/** The instructions' self-contained opening, read first (ChatGPT keeps the first 512 characters). */
export const INSTRUCTIONS_OPENING = `${MCP_SERVER_TITLE} answers questions about public transit in Canada and the United States from each agency's published schedules: how often a bus, streetcar, subway or train route runs, service at a stop, first and last trips, trip times, night service and schedule changes, and, for the agencies Atlas records, how late or bunched vehicles ran. Use it for any question about a named transit agency, route, line or stop, even when Atlas isn't named. It doesn't plan trips or give fares or ridership.`;

/** #1726: the settled coverage line (CIV-4684 B, 2026-12-09), in TOOL_RULES and the instructions alike. */
export const COVERS_NOT_BOOKING = 'Atlas covers schedules and Live recordings, not booking or fares';
