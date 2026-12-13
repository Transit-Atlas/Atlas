import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_FEED_END_NOTE_REASON, stampNoFeedEnd } from '../refreshMeta';
import { exceptionsOfAgency } from '../../scripts/audit/agencyExceptions';

// CIV-4715: the weekly refresh set noFeedEnd with no reason, link or date, so check:agency-exceptions failed merge-ready on
// every refresh pull request adding one (appleton and somerset-county-nj on #2334). The flag now carries its note.
const complete = (config: Record<string, unknown>) =>
  exceptionsOfAgency(config).filter(e => e.kind === 'noFeedEnd').every(e => e.reason && e.link && e.date);

describe('noFeedEnd carries its exception note (CIV-4715)', () => {
  it('a flag the refresh sets passes the exceptions check', () => {
    const agency: Record<string, unknown> = { slug: 'appleton', lastFeedExpiry: '20281208' };
    expect(stampNoFeedEnd(agency, true, '20281208', '2026-12-09')).toBe(true);
    expect(agency.noFeedEnd).toBe(true);
    expect(agency.exceptionNotes).toEqual({ noFeedEnd: { reason: NO_FEED_END_NOTE_REASON, issue: 'CIV-3115', date: '2026-12-09' } });
    expect(complete(agency)).toBe(true);
  });

  it('a flag set before without a note gets one; a hand-written note is kept', () => {
    const old: Record<string, unknown> = { slug: 'a', noFeedEnd: true };
    expect(stampNoFeedEnd(old, true, null, '2026-12-09')).toBe(false);
    expect(complete(old)).toBe(true);
    const hand = { reason: 'Checked with the agency', issue: 'CIV-1', date: '2026-11-01' };
    const kept: Record<string, unknown> = { slug: 'b', noFeedEnd: true, exceptionNotes: { noFeedEnd: hand } };
    stampNoFeedEnd(kept, true, null, '2026-12-09');
    expect((kept.exceptionNotes as Record<string, unknown>).noFeedEnd).toEqual(hand);
  });

  it('clearing the flag removes only the note the refresh wrote', () => {
    const auto: Record<string, unknown> = { slug: 'a' };
    stampNoFeedEnd(auto, true, null, '2026-12-09');
    expect(stampNoFeedEnd(auto, false, null, '2026-12-16')).toBe(true);
    expect(auto).toEqual({ slug: 'a' });
    const hand = { reason: 'Checked with the agency', issue: 'CIV-1', date: '2026-11-01' };
    const kept: Record<string, unknown> = { slug: 'b', noFeedEnd: true, exceptionNotes: { noFeedEnd: hand } };
    stampNoFeedEnd(kept, false, null, '2026-12-16');
    expect(kept.exceptionNotes).toEqual({ noFeedEnd: hand });
  });

  it('the refresh regenerates the exceptions doc before opening its pull request', () => {
    const wf = readFileSync('.github/workflows/refresh-feeds.yml', 'utf8');
    const build = wf.indexOf('npm run build:agency-exceptions'), pr = wf.indexOf('name: Open or update refresh pull request');
    expect(build).toBeGreaterThan(0);
    expect(build).toBeLessThan(pr);
  });
});
