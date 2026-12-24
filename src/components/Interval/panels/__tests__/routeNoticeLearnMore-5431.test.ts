/**
 * CIV-5431: the route card's footer notices draw one CardHelpNotice, and routeNoticeLearnMore gives each code's Learn more
 * the arguments its own block passed before. Each case below is that block's object, written out as it was.
 */
import { describe, expect, it } from 'vitest';
import { routeNoticeLearnMore } from '../routeNoticeLearnMore';
import { feedCheckInfo } from '../../cardUi';
import { explainerFor } from '../../../../../shared/noticeCopy';

const routeAgency = { name: 'Example Transit', websiteUrl: 'https://example.org', manualFeedSource: true, lastRefreshedAt: '2026-12-01', lastFeedCheckAt: '2026-12-10', expiredFeedCheckCount: 2, expiredFeedCheckSince: '2026-12-05' } as never;
const facts = { routeAgency, listingEndedDate: '2026-11-30', listingEnded: true, expDateStr: '' };

describe("a footer notice's Learn more passes what it did before (CIV-5431)", () => {
  it('N25', () => expect(routeNoticeLearnMore('N25', facts)).toEqual({
    helpTopic: explainerFor('N25'), agencyName: 'Example Transit', listingEndedDate: '2026-11-30', listingEnded: true, ...feedCheckInfo(routeAgency),
  }));
  for (const code of ['N2', 'N3'] as const) {
    it(code, () => expect(routeNoticeLearnMore(code, facts)).toEqual({
      helpTopic: explainerFor(code), agencyName: 'Example Transit', expDateStr: undefined, manualFeedSource: true, ...feedCheckInfo(routeAgency),
    }));
  }
  it('N1', () => expect(routeNoticeLearnMore('N1', facts)).toEqual({ helpTopic: explainerFor('N1'), agencyName: 'Example Transit', websiteUrl: 'https://example.org' }));
  for (const code of ['N6', 'N7', 'N148'] as const) {
    it(code, () => expect(routeNoticeLearnMore(code, facts)).toEqual({ helpTopic: explainerFor(code), agencyName: 'Example Transit' }));
  }
  it('with no agency, the names are undefined as before', () => {
    expect(routeNoticeLearnMore('N1', { routeAgency: undefined })).toEqual({ helpTopic: explainerFor('N1'), agencyName: undefined, websiteUrl: undefined });
  });
});
