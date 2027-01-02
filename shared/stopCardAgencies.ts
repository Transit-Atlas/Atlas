import { agencyNames } from './agencyName';
import type { StopRoute } from './stopRoutes';

/**
 * The agencies a stop card names: those of its listed routes, in order; where no route runs in the period (N35,
 * CIV-1310), the clicked stop's own agency, so the card still says whose stop it is.
 */
export function stopCardAgencies(
  routes: ReadonlyArray<Pick<StopRoute, 'agencyName'>>,
  selectedStop: string | null,
  agencies: ReadonlyArray<Parameters<typeof agencyNames>[0] & { slug: string }>,
): string[] {
  const names = [...new Set(routes.map(r => r.agencyName))];
  if (names.length > 0 || !selectedStop) return names;
  const own = agencies.find(a => a.slug === selectedStop.split('::')[0]);
  return own ? [agencyNames(own).name] : [];
}
