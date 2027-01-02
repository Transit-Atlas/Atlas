import { pickInForce } from '../../../utils/pickInForce';
import { stopRouteListed } from '../../../../shared/stopCardLines';
import type { StopRoute } from '../../../../shared/stopRoutes';

/**
 * CIV-7377: the agency pill in force. The picked agency only while the card lists a route of its in this period; else none, so
 * every agency shows (a change of time or day left the card blank, with no pill to clear once one agency remained).
 */
export function stopAgencyInForce(
  picked: string | null,
  routes: ReadonlyArray<Parameters<typeof stopRouteListed>[0] & Pick<StopRoute, 'agencyName'>>,
  stopName?: string,
): string | null {
  return pickInForce(picked, name => routes.some(r => r.agencyName === name && stopRouteListed(r, stopName)));
}
