import type { Agency } from '../../../App';
import type { OpenInfoOptions } from '../../InfoPanel';
import type { CardFooterNotice } from '../../../../shared/routeCardNotices';
import { explainerFor } from '../../../../shared/noticeCopy/explainers';
import { feedCheckInfo } from '../cardUi';

/** The route card's facts a footer notice's Learn more passes to the About panel. */
export interface RouteNoticeFacts {
  routeAgency: Agency | undefined;
  listingEndedDate?: string;
  listingEnded?: boolean;
  expDateStr?: string;
}

/**
 * CIV-5431: the About panel's arguments for a route card footer notice's Learn more (every CardHelpNotice code: N25,
 * N2/N3, N1, N6/N7), so the card draws one CardHelpNotice for all of them instead of one block each. Each code passes
 * exactly what its own block passed.
 */
export function routeNoticeLearnMore(code: Exclude<CardFooterNotice['code'], 'N4' | 'N5' | 'N148'>, f: RouteNoticeFacts): OpenInfoOptions {
  const base = { helpTopic: explainerFor(code), agencyName: f.routeAgency?.name };
  switch (code) {
    // N25 (CIV-1055): most of the agency's routes stopped being listed; the card shows their last listed week.
    case 'N25': return { ...base, listingEndedDate: f.listingEndedDate, listingEnded: f.listingEnded, ...feedCheckInfo(f.routeAgency) };
    case 'N2':
    case 'N3': return { ...base, expDateStr: f.expDateStr || undefined, manualFeedSource: f.routeAgency?.manualFeedSource, ...feedCheckInfo(f.routeAgency) };
    case 'N1': return { ...base, websiteUrl: f.routeAgency?.websiteUrl ?? undefined };
    // N6 and N7: a Learn more naming the agency.
    default: return base;
  }
}
