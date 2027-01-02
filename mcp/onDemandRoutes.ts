/** CIV-8259: the tools that read waits straight from the timetable ask here which routes run on demand (shared/onDemandRoute.ts), and give those no wait. */
import type { DayType } from '../shared/dayTypes';
import type { McpAgency } from '../shared/mcpStore';
import * as data from './atlasData';
import type { StopDepartures } from './tripData';

export const ON_DEMAND_NO_WAIT = 'Atlas gives no wait for an on-demand route: its times are ones people can ask for, not buses that come anyway. Give its trips where they are here, and never work out a wait from them.';

/** The ids of the agency's routes that run on demand on a day type. */
export async function onDemandRouteIds(agency: McpAgency, day: DayType): Promise<ReadonlySet<string>> {
  return new Set((await data.routeList(agency, day)).filter(r => r.onDemand).flatMap(r => r.routeIds));
}

/** A reading's trips, without its wait or longest wait. */
export const tripsWithoutWait = ({ trips, departures }: { trips: number; departures: number }): { trips: number; departures: number } => ({ trips, departures });

/** A stop's buses on the routes that don't run on demand, the only ones a wait is read from, and the note to give where others were left out. */
export async function timedAtStop(agency: McpAgency, day: DayType, routeIds: readonly string[] | null | undefined, all: StopDepartures[] | null, read: (routeIds: readonly string[]) => Promise<StopDepartures[] | null>) {
  const onDemand = await onDemandRouteIds(agency, day), timed = routeIds?.filter(id => !onDemand.has(id));
  const leftOut = all != null && timed != null && timed.length < routeIds!.length;
  const waited = leftOut ? await read(timed) : all;
  return { waited, onDemandNote: leftOut && waited ? { onDemandNote: ON_DEMAND_NO_WAIT } : {} };
}
