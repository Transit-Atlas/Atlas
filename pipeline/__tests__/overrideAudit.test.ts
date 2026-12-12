import { describe, expect, it } from 'vitest';
import {
  clearOverrideUserFacingOnFeedChange,
  formatOverrideIssueUrlClearedLog,
  formatOverrideResolvedLog,
  formatOverrideUserFacingClearedLog,
  reconcileExcludeRouteShortNames,
  upstreamFeedChanged,
} from '../overrideAudit.js';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { reviewStatusForNewFeed, shouldReviewNextFeed } from '../feedReview.js';

describe('data quality review threshold', () => {
  it('reviews the next feed after two flagged feeds in the last ten', () => {
    const records = Array.from({ length: 10 }, (_, i) => ({ result: i === 2 || i === 8 ? 'issue' as const : 'clean' as const }));
    expect(shouldReviewNextFeed(records)).toBe(true);
  });

  it('does not review after one flagged feed or with too little history', () => {
    expect(shouldReviewNextFeed([{ result: 'issue' }])).toBe(false);
    expect(shouldReviewNextFeed([
      { result: 'issue' }, { result: 'clean' }, { result: 'clean' }, { result: 'clean' },
    ])).toBe(false);
  });

  it('only counts the ten most recent reviewed feeds', () => {
    const records = Array.from({ length: 10 }, () => ({ result: 'clean' as const }));
    records.unshift({ result: 'issue' });
    expect(shouldReviewNextFeed(records)).toBe(false);
  });
});

describe('hand-set review for one feed file (CIV-828)', () => {
  const VERSION = 'UTC: 21-Oct-2026 21:10';

  it('puts the named file under review, with no review history', () => {
    expect(reviewStatusForNewFeed([], VERSION, VERSION)).toBe('review');
  });

  it('drops the review when a different file arrives', () => {
    expect(reviewStatusForNewFeed([], VERSION, 'UTC: 20-Nov-2026 18:02')).toBeUndefined();
    expect(reviewStatusForNewFeed([], VERSION, null)).toBeUndefined();
  });

  it('changes nothing for an agency without the field: the review history alone decides', () => {
    const flagged = Array.from({ length: 10 }, (_, i) => ({ result: i === 2 || i === 8 ? 'issue' as const : 'clean' as const }));
    for (const records of [[], [{ result: 'issue' as const }], flagged]) {
      for (const version of [VERSION, null, undefined]) {
        const fromHistory = shouldReviewNextFeed(records) ? 'review' : undefined;
        expect(reviewStatusForNewFeed(records, undefined, version)).toBe(fromHistory);
        expect(reviewStatusForNewFeed(records, null, version)).toBe(fromHistory);
      }
    }
  });

  it('is never set alongside a correction note, which would hide the notice', () => {
    const dir = resolve('config/agencies');
    const handSet = readdirSync(dir).filter(file => file.endsWith('.json') && file !== 'order.json')
      .map(file => JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as { slug?: string; reviewFeedVersion?: string; overrideNote?: string })
      .filter(agency => agency.reviewFeedVersion);
    expect(handSet.filter(agency => agency.overrideNote).map(agency => agency.slug)).toEqual([]);
  });
});

describe('reconcileExcludeRouteShortNames', () => {
  it('flags exclusions still present in the feed', () => {
    const present = new Set(['1', 'Test', '11']);
    expect(reconcileExcludeRouteShortNames(present, ['Test'])).toEqual({
      stillNeeded: ['Test'],
      resolved: [],
    });
  });

  it('flags exclusions absent from a new feed version', () => {
    const present = new Set(['1', '11']);
    expect(reconcileExcludeRouteShortNames(present, ['Test'])).toEqual({
      stillNeeded: [],
      resolved: ['Test'],
    });
  });

  it('matches case-insensitively', () => {
    const present = new Set(['test']);
    expect(reconcileExcludeRouteShortNames(present, ['Test']).stillNeeded).toEqual(['Test']);
  });
});

describe('upstreamFeedChanged', () => {
  it('is false on first ingest with no prior snapshot', () => {
    expect(upstreamFeedChanged({}, '20240101', 'v2')).toBe(false);
  });

  it('is true when feed_version changes', () => {
    expect(upstreamFeedChanged(
      { lastFeedVersion: 'S1000045' },
      null,
      'S1000099',
    )).toBe(true);
  });

  it('is false when feed_version is unchanged', () => {
    expect(upstreamFeedChanged(
      { lastFeedVersion: 'S1000045' },
      null,
      'S1000045',
    )).toBe(false);
  });
});

describe('clearOverrideUserFacingOnFeedChange', () => {
  it('clears issueUrl and overrideNote on new upstream file but keeps exclusions', () => {
    const agency = {
      lastFeedVersion: 'S1000045',
      issueUrl: 'https://github.com/Transit-Atlas/Atlas/issues/144',
      overrideNote: 'Hidden test route.',
      excludeRouteShortNames: ['Test'],
    };
    expect(clearOverrideUserFacingOnFeedChange(agency, null, 'S1000099')).toBe(true);
    expect(agency.issueUrl).toBeUndefined();
    expect(agency.overrideNote).toBeUndefined();
    expect(agency.excludeRouteShortNames).toEqual(['Test']);
  });

  it('keeps the issue link behind correction notices when the feed changes (CIV-4799)', () => {
    const agency = {
      lastFeedVersion: 'S1000045',
      issueUrl: 'https://github.com/Transit-Atlas/Atlas-Internal/issues/1393',
      correctionNotices: [{ routes: ['30Z'], kind: 'trip-split' }],
      overrideNote: 'Hidden test route.',
    };
    expect(clearOverrideUserFacingOnFeedChange(agency, null, 'S1000099')).toBe(true);
    expect(agency.issueUrl).toBe('https://github.com/Transit-Atlas/Atlas-Internal/issues/1393');
    expect(agency.overrideNote).toBeUndefined();
    const linkOnly = { lastFeedVersion: 'S1', issueUrl: 'https://github.com/Transit-Atlas/Atlas-Internal/issues/1', correctionNotices: [{}] };
    expect(clearOverrideUserFacingOnFeedChange(linkOnly, null, 'S2')).toBe(false);
    expect(linkOnly.issueUrl).toBeDefined();
    // A hand-set link with no override note beside it is not override copy, so a new feed leaves it.
    const plain = { lastFeedVersion: 'S1', issueUrl: 'https://github.com/Transit-Atlas/Atlas-Internal/issues/1183' };
    expect(clearOverrideUserFacingOnFeedChange(plain, null, 'S2')).toBe(false);
    expect(plain.issueUrl).toBeDefined();
  });

  it('does not clear when feed version is unchanged', () => {
    const agency = {
      lastFeedVersion: 'S1000045',
      overrideNote: 'Hidden test route.',
    };
    expect(clearOverrideUserFacingOnFeedChange(agency, null, 'S1000045')).toBe(false);
    expect(agency.overrideNote).toBeDefined();
  });
});

describe('formatOverrideUserFacingClearedLog', () => {
  it('mentions re-verify if override still needed', () => {
    expect(formatOverrideUserFacingClearedLog('rockford')).toContain('excludeRouteShortNames kept');
  });
});

describe('formatOverrideIssueUrlClearedLog', () => {
  it('mentions re-file if override still needed', () => {
    expect(formatOverrideIssueUrlClearedLog(
      'rockford',
      'https://github.com/Transit-Atlas/Atlas/issues/144',
    )).toContain('excludeRouteShortNames kept');
  });
});

describe('formatOverrideResolvedLog', () => {
  it('suggests removing override from index.json after upstream fix', () => {
    const msg = formatOverrideResolvedLog('rockford', ['Test'], 'https://github.com/Transit-Atlas/Atlas/issues/144');
    expect(msg).toContain('drop excludeRouteShortNames from index.json');
    expect(msg).not.toContain('Closes');
  });
});

describe('upstreamFeedChanged with a capped recorded expiry (#688)', () => {
  it('does not report a change when the uncapped expiry matches', () => {
    expect(upstreamFeedChanged({ lastFeedExpiry: '20281007', lastPeekedExpiry: '20500101' }, '20500101', null)).toBe(false);
  });
  it('reports a change when the uncapped expiry differs', () => {
    expect(upstreamFeedChanged({ lastFeedExpiry: '20281007', lastPeekedExpiry: '20500101' }, '20491231', null)).toBe(true);
  });
  it('falls back to the recorded expiry for older records', () => {
    expect(upstreamFeedChanged({ lastFeedExpiry: '20261231' }, '20261231', null)).toBe(false);
    expect(upstreamFeedChanged({ lastFeedExpiry: '20261231' }, '20270630', null)).toBe(true);
  });
});
