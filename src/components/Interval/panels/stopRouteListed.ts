import { resolveBranchLabel } from '../../../../shared/format';
import { pickInForce } from '../../../utils/pickInForce';
import type { StopBranch, StopRoute } from '../../../../shared/stopRoutes';

/**
 * A destination row's label at this stop (resolveBranchLabel): where its sign says it goes, or the stop it ends at where the sign names no
 * place (CIV-7795). '' only where neither is known, which leaves the row out.
 * CIV-5456: the card's route count reads the same labels (stopRouteListed), so it counts only routes the card lists.
 */
export function stopBranchLabel(branch: StopBranch, route: { shortName: string; longName: string; stopName?: string }, multipleDirections: boolean): string {
  return resolveBranchLabel({
    headsign: branch.headsign,
    endStopName: branch.endStopName,
    loopsHere: branch.loopsHere,
    shortName: route.shortName,
    longName: route.longName,
    directionId: branch.directionId,
    multipleDirections,
    stopName: route.stopName,
  });
}

/** Whether the stop card lists this route: a no-number line, or at least one destination row with a label (CIV-5456). */
export function stopRouteListed(route: Pick<StopRoute, 'shortName' | 'longName' | 'branches' | 'noNumber'>, stopName?: string): boolean {
  if (route.noNumber) return true;
  const multiple = new Set(route.branches.map(b => b.directionId)).size > 1;
  return route.branches.some(b => stopBranchLabel(b, { shortName: route.shortName, longName: route.longName, stopName }, multiple) !== '');
}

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
