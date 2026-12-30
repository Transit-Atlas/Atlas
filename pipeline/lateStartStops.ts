/**
 * CIV-7670: the stops that read their own late start or early end, by name: agency::route::direction::day|stop. A row's stops take their from / until
 * words from its measuring stop, and where that stop has none, a stop with fewer buses says nothing of its own later start. Two of the twelve weekday
 * buses of Yuma's 4 miss stop 79, so its first after 3 PM is the 4:32, and the card gave "every 60 min" for 3 to 7 PM with no start time.
 * Also in scripts/audit/codeExceptions.ts. Goes when every such stop reads its own (CIV-7598).
 */
const OWN_START: ReadonlySet<string> = new Set(['ycat::4::0::Weekday|79']);

/** Whether an agency's stop on a row reads its own late start or early end. */
export const readsOwnLateStart = (slug: string | undefined, route: string, dirId: string | number, day: string, stopId: string): boolean =>
  OWN_START.has(`${slug}::${route}::${dirId}::${day}|${stopId}`);
