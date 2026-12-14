import { LIVE_AGENCY_SLUGS } from '../../../../shared/livePollingConfig';
import { localOnlyLiveSlugs } from '../../../../shared/liveAccess';
import { ATLAS_MODE, LIVE_ENABLED } from '../../../../shared/rules/flags';

/** CIV-4187: the recorder's agencies shown on this build's Live map only (Spokane, on the Mac's dev build); the rule is shared/liveAccess.ts's. */
export const LOCAL_ONLY_LIVE_SLUGS: readonly string[] = localOnlyLiveSlugs(LIVE_ENABLED, ATLAS_MODE);

// Eligible slugs: the one list of live agencies (CIV-1691, CIV-1797), plus the local-only ones above.
export const ELIGIBLE_SLUGS = new Set([...LIVE_AGENCY_SLUGS, ...LOCAL_ONLY_LIVE_SLUGS]);

export const MIN_LIVE_ZOOM = 9;
