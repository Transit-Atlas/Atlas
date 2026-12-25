/**
 * CIV-5541 (folds in Atlas-Internal#1718), Product's option 1 (manager's pick, 2026-12-14): Claude, Gemini web and ChatGPT
 * skipped Atlas for a plain transit question unless it was named. Apps pick tools by a description's first words (OpenAI's
 * metadata guide: "Use this when…"), so the tools plain questions need open with when to use them, in the words people ask in.
 * Product's text, as drafted on CIV-5541; mcpToolPickup-5541.test checks each lead is first.
 */
import { MCP_SERVER_TITLE } from '../shared/pageNames';
import { PUBLIC_TIER_MAXES } from '../shared/config';
import { headwayEveryList } from '../shared/headwayText';

export const USE_WHEN: Readonly<Record<string, string>> = {
  route_frequency: 'Use this when someone asks how often a transit route runs or when its first and last trips are ("how often does TTC 504 run", "how frequent is the 36 bus on Sundays"). "How late does it run" can mean its last trip or how often it runs behind schedule: give the last trip from here and also call route_reliability. For the wait when changing from another route they name, use transfer_waits.',
  // CIV-7463: 5 of 24 transfer questions got the second route's frequency as the wait, the arriving route's times never read.
  stop_frequency: 'Use this when someone asks how often buses or trains come at a stop or station. When they name the route they arrive on there and ask how long they wait for the next one, use transfer_waits.',
  transfer_waits: 'Use this when someone changes from one route to another and asks how long the wait is, however they put it ("I get off the 35 at Pioneer Village and take Line 1, how long will I wait", "is the connection from the 1 to the 55 good"). How often the second route runs is not that wait: the two timetables can meet well or badly, so never answer with it, or with half of it.',
  routes_at_frequency: "Use this when someone asks which of an agency's routes run every N minutes or better.",
  list_agencies: 'Use this when someone asks which transit agencies Atlas covers in a place, or to check an agency\'s name.',
  route_reliability: 'Use this when someone asks how late or reliable a route is, or how late it runs: call it even when the person may mean the last trip, and give both.',
  // CIV-5871 (#1781): "stretches where nothing has come for half an hour" never said "right now", so it went to
  // route_bunching's past week and the model's own cut-off, never route_now's noneSeen over its last half hour.
  route_now: 'Use this when someone asks how a route is running right now, where its vehicles are, or whether a stretch has had nothing come for half an hour ("are there stretches where nothing has come for half an hour"), or whether a vehicle has just passed a stop ("the 504 passed Spadina 2 minutes ago, right?"): stop_now only looks ahead.',
  // Atlas-Internal#1839, #1826, #1818, #1820, #1824, #1836 (round b3): questions these tools answer went to route_frequency,
  // stop_frequency, service_amounts or no tool at all, since their descriptions opened with what they return, not when to call them.
  // Atlas-Internal#1807 (round b3 T4): a shuttle question got a bus count built on the train's trip time, given as fact.
  buses_needed: "Use this when someone asks how many buses or vehicles a route needs at a frequency. For buses replacing a closed rail stretch (a shuttle), Atlas has no road travel times: give the line's frequency and trip time from Atlas, and any bus count as your own estimate, saying it uses the train's time.",
  route_speed: 'Use this when someone asks how fast a route moves or how slow it is ("how fast does route 12 go"), not how often it runs.',
  routes_near: 'Use this when someone asks which routes serve a corner, street, station or place ("which routes serve Bathurst and Bloor"): it lists every route there, then give each one\'s frequency.',
  route_standards: `Use this when someone asks how an agency's routes do against a frequency over the day, or for an average or overall figure across all its routes ("average midday frequency across all TTC routes"): call it at each of the map's bars (${headwayEveryList(PUBLIC_TIER_MAXES, 'comma')}) and give the count at each.`,
  on_demand_zones: 'Use this when someone asks about on-demand, flex, microtransit or dial-a-ride service (an on-demand zone, Metro Flex, "Flex"): when and where it runs, including holidays.',
  // CIV-6250: an assistant that searches for tools never found this one for "night bus" questions (Muse round, CIV-6093).
  night_service: 'Use this when someone asks about night buses, overnight, all-night or 24-hour service ("which routes run all night", "is there a night bus", "which routes run every 30 minutes at night").',
  // Atlas-Internal#2067: "a route card says every 8 but the list says every 10" was answered from code read with a shell, with no Atlas tool called.
  explain_method: 'Use this when someone asks why two Atlas figures differ ("a route card says every 8 but the route list says every 10"), which one is right, why Atlas says a schedule may be out of date (topic quality), or what a term means: give every view it lists, the single stop\'s included.',
  network_now: 'Use this when someone asks how many of an agency\'s vehicles are out right now. For whether anything is running on an agency right now, also call routes_at_frequency with period "now" and give what is scheduled then, with the day and time used.',
};

/** The server's own description (serverInfo.description, MCP 2025-11-25: what this implementation does). */
export const SERVER_DESCRIPTION = 'Public transit schedules for agencies across Canada and the US: how often routes and stops are served, first and last trips, trip times and schedule changes, and recorded lateness and bunching for the agencies Atlas records.';

/** The instructions' self-contained opening, read first (ChatGPT keeps the first 512 characters). */
export const INSTRUCTIONS_OPENING = `${MCP_SERVER_TITLE} answers questions about public transit in Canada and the United States from each agency's published schedules: how often a bus, streetcar, subway or train route runs, service at a stop, first and last trips, trip times, night service and schedule changes, and, for the agencies Atlas records, how late or bunched vehicles ran. Use it for any question about a named transit agency, route, line or stop, even when Atlas isn't named. It doesn't plan trips or give fares or ridership.`;

/** #1726: the settled coverage line (CIV-4684 B, 2026-12-09), in TOOL_RULES and the instructions alike. */
export const COVERS_NOT_BOOKING = 'Atlas covers schedules and Live recordings, not booking or fares';
