/** CIV-8259: the tools that read waits straight from the timetable ask here which routes run on demand (shared/onDemandRoute.ts), and give those no wait. */
import type { DayType } from '../shared/dayTypes';
import type { McpAgency } from '../shared/mcpStore';
import * as data from './atlasData';

/** The ids of the agency's routes that run on demand on a day type. */
export async function onDemandRouteIds(agency: McpAgency, day: DayType): Promise<ReadonlySet<string>> {
  return new Set((await data.routeList(agency, day)).filter(r => r.onDemand).flatMap(r => r.routeIds));
}

/** A reading's trips, without its wait or longest wait. */
export const tripsWithoutWait = ({ trips, departures }: { trips: number; departures: number }): { trips: number; departures: number } => ({ trips, departures });
