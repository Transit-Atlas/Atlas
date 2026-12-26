import { describe, expect, it } from 'vitest';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { liveAgencyConfig } from '../../shared/liveAgencyConfig';
import { EMPTY_SNAPSHOT_MAX_BYTES, inServiceGapSec, lastRecordedText, silentFeeds, silentIssueReason, silentReason, serviceHoursFromKeys, type RecorderFeedState } from '../ops/recorderSilent';
import { oneIssueAction } from '../ops/oneIssue';
import { issueBody, markerNames, RECORDER_CHECK_NAME, RECORDER_LISTING_FAILED } from '../ops/uptime-check';

// CIV-5463 part B: a Live recorder feed silent for 2 hours in service hours. UTC zone keeps the clock plain.
const TZ = 'UTC';
const at = (h: number, m = 0) => Date.UTC(2026, 11, 10, h, m) / 1000;
const daytime = Array.from({ length: 24 }, (_, h) => h >= 6 && h < 22); // service 06:00-22:00
const feed = (newestSec: number | null): RecorderFeedState => ({ slug: 'x', newestSec, timeZone: TZ, serviceHours: daytime });

describe('the silent recorder feed rule', () => {
  it('flags a 2.5 h gap in the daytime', () => {
    expect(silentFeeds([feed(at(9, 0))], at(11, 30))).toEqual(['x']);
  });
  it('does not flag a gap shorter than 2 h in the daytime', () => {
    expect(silentFeeds([feed(at(9, 0))], at(10, 50))).toEqual([]);
  });
  it('never counts an overnight gap', () => {
    expect(silentFeeds([feed(at(22, 30))], at(5, 30) + 86400)).toEqual([]);
  });
  it('measures only the in-service part when the gap straddles the start of service', () => {
    // silent from 04:30 to 07:30: 1.5 h of it is in service
    expect(inServiceGapSec(at(4, 30), at(7, 30), TZ, daytime)).toBe(90 * 60);
    expect(silentFeeds([feed(at(4, 30))], at(7, 30))).toEqual([]);
    expect(silentFeeds([feed(at(4, 30))], at(8, 30))).toEqual(['x']);
  });
  it('measures a gap that straddles the end of service the same way', () => {
    expect(silentFeeds([feed(at(20, 30))], at(23, 30))).toEqual([]); // 1.5 h in service
    expect(silentFeeds([feed(at(19, 30))], at(23, 30))).toEqual(['x']); // 2.5 h in service
  });
  it('treats a feed with no snapshot at all as silent, inside service hours only', () => {
    expect(silentFeeds([feed(null)], at(12, 0))).toEqual(['x']);
  });
  it('reads service hours from the hours the feed recorded in on most of its last 3 days', () => {
    const key = (day: number, h: number, size = 400) => ({ key: `live/x/2026-12-0${day}/${Date.UTC(2026, 11, day, h) / 1000}.json`, size });
    const keys = [7, 8, 9].flatMap(d => [8, 9, 10].map(h => key(d, h)));
    keys.push(key(9, 3)); // one night snapshot with vehicles on one day only
    for (const d of [7, 8, 9]) keys.push(key(d, 2, EMPTY_SNAPSHOT_MAX_BYTES), key(d, 23, 190)); // empty snapshots every night: not service
    const hours = serviceHoursFromKeys(keys, TZ, at(12));
    expect(hours.flatMap((on, h) => (on ? [h] : []))).toEqual([8, 9, 10]);
  });
  it('#1936: a night hour with vehicles in only a few of its snapshots is not service', () => {
    const snap = (day: number, h: number, i: number, size: number) => ({ key: `live/x/2026-12-0${day}/${Date.UTC(2026, 11, day, h, i) / 1000}.json`, size });
    const hour = (day: number, h: number, withVehicles: number) => Array.from({ length: 40 }, (_, i) => snap(day, h, i, i < withVehicles ? 900 : 200));
    const keys = [7, 8, 9].flatMap(d => [...hour(d, 3, 4), ...hour(d, 12, 40), ...hour(d, 13, 20)]);
    const on = serviceHoursFromKeys(keys, TZ, at(12)).flatMap((x, h) => (x ? [h] : []));
    expect(on).toEqual([12, 13]); // 4 of 40 at 3 AM: thin night, not service; 20 of 40 is half: service
  });
  it('counts every hour as service when the feed has no recent data', () => {
    expect(serviceHoursFromKeys([], TZ, at(12)).every(Boolean)).toBe(true);
  });
});

describe('a feed that stays dead stays silent (CIV-7397)', () => {
  /** Service 06:00-22:00 up to `stopped`, then empty snapshots or none at all; 4 an hour, from Dec 1. */
  const history = (stopped: number, now: number, empties: boolean) => {
    const out: { key: string; size: number }[] = [];
    for (let sec = Date.UTC(2026, 11, 1) / 1000; sec < now; sec += 900) {
      if (sec >= stopped && !empties) break;
      const h = new Date(sec * 1000).getUTCHours();
      out.push({ key: `live/x/${new Date(sec * 1000).toISOString().slice(0, 10)}/${sec}.json`, size: sec < stopped && h >= 6 && h < 22 ? 900 : 200 });
    }
    return out;
  };
  /** As the alert reads it: it lists the last vehicle of today or yesterday, and the last 5 UTC days for the service hours. */
  const silentAt = (stopped: number, now: number, empties: boolean) => {
    const dayStart = Math.floor(now / 86400) * 86400, listed = history(stopped, now, empties).filter(o => Number(/(\d+)\.json/.exec(o.key)![1]) >= dayStart - 4 * 86400);
    const newest = Math.max(...listed.filter(o => o.size > EMPTY_SNAPSHOT_MAX_BYTES).map(o => Number(/(\d+)\.json/.exec(o.key)![1])).filter(s => s >= dayStart - 86400));
    return silentFeeds([{ slug: 'x', newestSec: Number.isFinite(newest) ? newest : null, timeZone: TZ, serviceHours: serviceHoursFromKeys(listed, TZ, now) }], now).length === 1;
  };
  for (const [name, stopHour] of [['before the morning', 5], ['early in the morning', 7], ['at midday', 12], ['in the evening', 20]] as const) {
    for (const empties of [true, false]) {
      it(`stopped ${name}, ${empties ? 'answering with no vehicles' : 'saving nothing'}: every check for six days says silent`, () => {
        const stopped = at(stopHour, 10), wrong: string[] = [];
        for (let now = stopped + 26 * 3600; now < stopped + 6 * 86400; now += 3600) if (!silentAt(stopped, now, empties)) wrong.push(new Date(now * 1000).toISOString().slice(5, 13));
        expect(wrong).toEqual([]);
      });
    }
  }
  it('a feed that is well is never silent at night', () => {
    for (let now = at(0); now < at(0) + 2 * 86400; now += 1800) expect(silentAt(Infinity, now, true), new Date(now * 1000).toISOString()).toBe(false);
  });
});

describe('the recorder lines in the uptime check', () => {
  it('the log line gives a count, and never a slug or an agency name (#1811)', () => {
    const body = [
      issueBody([{ name: RECORDER_CHECK_NAME, reason: silentReason(3) }]),
      issueBody([{ name: RECORDER_CHECK_NAME, reason: RECORDER_LISTING_FAILED }]),
      silentReason(1),
    ].join('\n').toLowerCase();
    expect(body).toContain('3 live recorder feeds have recorded nothing for 2 hours in service hours');
    for (const slug of RECORDER_SLUGS) {
      const word = (name: string) => new RegExp(`\\b${name.toLowerCase().replace(/[^a-z0-9]+/g, '\\W+')}\\b`);
      expect(body, slug).not.toMatch(word(slug));
      expect(body, slug).not.toMatch(word(liveAgencyConfig(slug, 'UTC').shortName));
    }
  });
  it('the issue line (private repo) names each silent feed and when it last recorded a vehicle, in Toronto time (CIV-6238)', () => {
    // 2026-12-16 06:12 UTC is 1:12 AM in Toronto.
    const line = silentIssueReason([{ slug: 'kingston', newestSec: Date.UTC(2026, 11, 16, 6, 12) / 1000 }, { slug: 'other', newestSec: null }]);
    expect(line).toBe('2 Live recorder feeds have recorded nothing for 2 hours in service hours: kingston (last recorded a vehicle Dec 16, 1:12 AM Toronto time), other (no vehicle in the last 2 days)');
    expect(lastRecordedText(null)).toBe('no vehicle in the last 2 days');
  });
  it('a second feed going silent, or one coming back, updates the open issue; the same feeds do not (CIV-7397)', () => {
    const issue = (...feeds: string[]) => issueBody([{ name: RECORDER_CHECK_NAME, reason: silentIssueReason(feeds.map(slug => ({ slug, newestSec: null }))), parts: feeds }]);
    const action = (before: string, now: string) => oneIssueAction(markerNames(now), markerNames(before));
    expect(action(issue('kingston'), issue('kingston', 'barrie'))).toBe('update');
    expect(action(issue('kingston', 'barrie'), issue('barrie'))).toBe('update');
    expect(action(issue('kingston', 'barrie'), issue('barrie', 'kingston'))).toBe('none');
  });
  it('names no feed in the marker when none is given: the public log and a failed listing', () => {
    expect(markerNames(issueBody([{ name: RECORDER_CHECK_NAME, reason: silentReason(2) }]))).toEqual([RECORDER_CHECK_NAME]);
  });
});
