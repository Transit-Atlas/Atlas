import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { summarizeArtifact } from '../../pipeline/releaseDiff';
import { entriesToRead, linesIssueBody, linesMissing, readExpectedBack, reportedLines, type ExpectedBack } from '../ops/lines-back-check';
import { ALARM_MARKER, oneIssueAction } from '../ops/oneIssue';

/** CIV-6242: a line a person let through the gate for the holidays is looked for until it is back. */
const ttc: ExpectedBack = { slug: 'ttc', lines: ['938', '985'], from: '2027-01-05', until: '2027-02-28', linear: 'CIV-6416', why: 'holiday board' };
const live = (...lines: string[]) => new Map([['ttc', new Set(lines)]]);

describe('lines let through for a holiday (CIV-6242)', () => {
  it('names the ones still missing from the first day they are due, and none before', () => {
    expect(entriesToRead([ttc], '2027-01-04', [])).toEqual([]);
    expect(entriesToRead([ttc], '2027-01-05', [])).toEqual([ttc]);
    expect(linesMissing([ttc], live('29', '985'), '2027-01-05', [])).toEqual(['ttc:938']);
    expect(linesMissing([ttc], live('938', '985'), '2027-01-05', [])).toEqual([]);
  });

  it('reads the lines from a live route file by the number riders see, not the route id', () => {
    const feature = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.4, 43.7], [-79.3, 43.7]] }, properties: { routeId: '74001', routeShortName: '938', day: 'Weekday', routeType: 3 } };
    const drawn = Object.keys(summarizeArtifact(JSON.stringify({ type: 'FeatureCollection', features: [feature] }), null, 'ttc').lineRouteIds ?? {});
    expect(linesMissing([ttc], live(...drawn), '2027-01-05', [])).toEqual(['ttc:985']);
  });

  it('after its last day a reported line stays reported until it is back, and a new gap raises nothing', () => {
    expect(entriesToRead([ttc], '2027-12-24', [])).toEqual([]);
    expect(entriesToRead([ttc], '2027-03-01', ['ttc:938'])).toEqual([ttc]);
    expect(linesMissing([ttc], live(), '2027-03-01', ['ttc:938'])).toEqual(['ttc:938']);
  });

  it('the issue it writes gives back the same list, so a second run posts nothing and a full return closes it', () => {
    const body = linesIssueBody([ttc], ['ttc:938', 'ttc:985']);
    expect(body).toMatch(ALARM_MARKER);
    expect(oneIssueAction(['ttc:985', 'ttc:938'], reportedLines(body))).toBe('none');
    expect(oneIssueAction(['ttc:938'], reportedLines(body))).toBe('update');
    expect(oneIssueAction([], reportedLines(body))).toBe('close');
    expect(reportedLines(undefined)).toBeNull();
  });

  it('lists the 13 lines let through on December 21, at agencies in the registry', () => {
    const expected = readExpectedBack();
    expect(expected.find(e => e.slug === 'ttc')?.lines).toEqual(['830', '938', '941', '943', '944', '985']);
    expect(expected.find(e => e.slug === 'cata-lansing')?.lines).toEqual(['30', '31', '33', '34', '35', '36', '39']);
    for (const e of expected) {
      expect(existsSync(`config/agencies/${e.slug}.json`), e.slug).toBe(true);
      expect(e.from < e.until, e.slug).toBe(true);
    }
  });

  it('runs with the check that follows every data run, with read-only keys, whatever the other checks found', () => {
    const step = readFileSync('.github/workflows/data-landed-check.yml', 'utf8').split('- name: ').find(s => s.includes('lines-back-check.ts'))!;
    expect(step).toContain('if: ${{ !cancelled() }}');
    expect(step).toContain('secrets.R2_RO_ACCESS_KEY_ID');
    expect(step).not.toContain('secrets.R2_ACCESS_KEY_ID');
  });
});
