// CIV-5456: MiWay Kipling Platform 11. The agency pill counted 13 routes and the card listed 12 (an express whose only row
// ended at this station had no row), and 126 read "to At Mississauga Campus" for the feed's "University Of Toronto At
// Mississauga Campus" ("to" matched inside "Toronto").
import { describe, expect, it } from 'vitest';
import { cleanHeadsign } from '../../../../../shared/cleanHeadsign';
import { stopRouteListed } from '../../../../../shared/stopCardLines';
import type { StopBranch } from '../../../../../shared/stopRoutes';

const branch = (headsign: string | null, directionId = 0, endStopName?: string) =>
  ({ rKey: 'miway:126', headsign, directionId, ...(endStopName ? { endStopName } : {}) }) as unknown as StopBranch;

describe('MiWay Kipling Platform 11 stop card (CIV-5456)', () => {
  it('reads "to" only as a whole word: the University of Toronto campus keeps its name', () => {
    expect(cleanHeadsign('University Of Toronto At Mississauga Campus')).not.toBe('At Mississauga Campus');
    expect(cleanHeadsign('University Of Toronto At Mississauga Campus')).toMatch(/Toronto/);
    // TTC's express headsigns still read their destination after "Towards".
    expect(cleanHeadsign('960b Steeles West Express Towards Finch Station Via Pioneer Village Station')).toMatch(/^Finch/);
  });

  it('counts a route only where the card lists it', () => {
    const route = { shortName: '126', longName: 'Burnhamthorpe Express', noNumber: undefined };
    expect(stopRouteListed({ ...route, branches: [branch(null)] }, 'Kipling Platform 11')).toBe(false);
    expect(stopRouteListed({ ...route, branches: [branch(null), branch('University Of Toronto At Mississauga Campus', 1)] }, 'Kipling Platform 11')).toBe(true);
    expect(stopRouteListed({ ...route, branches: [], noNumber: { rKey: 'miway:307', text: 'Irregular' } }, 'Kipling Platform 11')).toBe(true);
  });
});
