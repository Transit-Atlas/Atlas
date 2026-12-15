// CIV-5960: nfta's config fix (a mode override, CIV-5947) merged, but the daily expiry check kept skipping its refused zip
// ("refusedAgain") until the weekly refresh. A refusal now holds only under the settings it was refused with.
import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkCandidate, expiringFeedCandidates, refusalSettingsKey, type ExpiryCheckAgency } from '../feedExpiryCheck.js';
import { feedSetSha256 } from '../feedPeek.js';
import { stampFeedMeta } from '../refreshMeta.js';

const feed = async (end: string) => {
  const zip = new JSZip();
  zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt1,08:00:00,08:00:00,s1,1\n');
  zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,${end}\n`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
};
const today = '20261031';
const now = new Date('2026-10-31T14:00:00Z');
const held = { slug: 'held', feedUrl: 'https://held.example/gtfs.zip', lastPeekedExpiry: '20261105' } as ExpiryCheckAgency;
const key = (a: ExpiryCheckAgency, approvals = []) => refusalSettingsKey(a as never, approvals);
const checkWith = async (a: ExpiryCheckAgency, zip: Buffer, approvals: never[] = []) =>
  checkCandidate(expiringFeedCandidates([a], { todayYmd: today, days: 7, approvals })[0], async () => zip, now);
const refusedUnder = (a: ExpiryCheckAgency, zip: Buffer) => ({ ...a, refusedFeedSha256: feedSetSha256([zip]), refusedConfigKey: key(a) });

describe('a refused feed after a config change (CIV-5960)', () => {
  it('stays skipped while the settings are the ones it was refused under', async () => {
    const zip = await feed('20261219');
    expect(await checkWith(refusedUnder(held, zip), zip)).toMatchObject({ newer: false, refusedAgain: true });
  });

  it('is tried again the next day once a merged change alters processing, a mode override or a gate approval', async () => {
    const zip = await feed('20261219');
    const before = refusedUnder(held, zip);
    const processing = { ...before, excludeRouteShortNames: ['R1'] } as ExpiryCheckAgency;
    const mode = { ...before, modeOverrides: [{ routeType: 1, routeLongName: 'Metro Rail', mode: 100 }] } as ExpiryCheckAgency;
    for (const fixed of [processing, mode]) {
      const r = await checkWith(fixed, zip);
      expect(r.newer).toBe(true);
      expect(r.refusedAgain).toBeUndefined();
    }
    const approval = { slug: 'held', flag: 'mode-lost', quote: 'ok', linear: 'CIV-1', approved: '2026-12-15', expires: '2027-01-14' } as never;
    expect((await checkWith(before, zip, [approval])).newer).toBe(true);
    expect((await checkWith(before, zip, [{ ...(approval as object), slug: 'other' } as never])).newer).toBe(false);
  });

  it('is tried again when the refusal predates the key (nfta, Dec 14)', async () => {
    const zip = await feed('20261219');
    expect((await checkWith({ ...held, refusedFeedSha256: feedSetSha256([zip]) }, zip)).newer).toBe(true);
  });

  it('refresh records the key with every refusal, and a processed feed clears it', () => {
    const src = readFileSync(new URL('../refresh/refreshAgency.ts', import.meta.url), 'utf8');
    const at = src.indexOf('agency.refusedFeedSha256 = ');
    expect(at).toBeGreaterThan(0);
    expect(src.slice(at, at + 400)).toContain('agency.refusedConfigKey = refusalSettingsKey(agency)');
    const a: Record<string, unknown> = { slug: 'held', refusedFeedSha256: 'abc', refusedSince: '20261214', refusedConfigKey: 'k' };
    stampFeedMeta(a as never, { feedExpiry: '20261219', peekedExpiry: '20261219', feedVersion: null, peekedVersion: null, todayYmd: today } as never);
    expect(a.refusedConfigKey).toBeUndefined();
  });
});
