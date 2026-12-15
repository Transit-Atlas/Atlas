/**
 * CIV-4374 (History B): when a period has several archived zips under its key and no stored hash names one, the
 * rebuild no longer takes the first by name. It reads each in the week the period was read (periodAnchorWeek) and the
 * one zip in force that week with the most trips wins (pickPeriodZipByVote, reusing firstFullWeekAnchor's week reading).
 * A tie reads the newest upload among the tied zips (CIV-5805); a tie with no upload order or no zip in force picks
 * nothing, so the period is not rebuilt and stays published. An already re-read
 * period picked by vote is replaced only with --approve-vote-reread (off by default); without it, KEPT PUBLISHED.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { zipSha256 } from '../feedPeek.js';
import type { ArchiveObject } from '../archiveSelection.js';
import type { PutResult } from '../historyV2.js';
import { periodAnchorWeek, pickPeriodZipByVote, pickZipSource, VOTE_NO_COVER, VOTE_TIE_NO_ORDER } from '../history-v2-fetch-pinned.js';
import { runUpload, type Remote } from '../history-v2-upload.js';
import { checkRereadReplacement, readFeedPath, replacementBackupKey, VOTE_PICK_NEEDS_APPROVAL, voteRereadReason, type ReadFeed } from '../historyV2Replace.js';

/** A tiny GTFS zip: one every-day service from `start` to `end` with `trips` trips (`tag` makes the bytes differ). */
async function gtfsZip(start: string, end: string, trips: number, tag = ''): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('agency.txt', `agency_id,agency_name,agency_url,agency_timezone\nA,Acme${tag},https://example.com,America/Toronto\n`);
  zip.file('routes.txt', 'route_id,route_short_name,route_type\nR1,1,3\n');
  zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,1,1,${start},${end}\n`);
  zip.file('trips.txt', `route_id,service_id,trip_id\n${Array.from({ length: trips }, (_, i) => `R1,S,t${i}`).join('\n')}\n`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

const PERIOD = '20260301';
const REF = '20260218'; // a Wednesday: the anchor week starts Monday 20260216
const KEY_A = `gtfs/archive/acme/${PERIOD}-aaaaaaaaaaaaaaaa.zip`; // first by name
const KEY_B = `gtfs/archive/acme/${PERIOD}-bbbbbbbbbbbbbbbb.zip`;

const KEY_C = `gtfs/archive/acme/${PERIOD}-cccccccccccccccc.zip`; // last by name

/** Upload times (ms) per key; a key left out has no listing entry. */
function listing(times: Record<string, number | null>): () => Promise<ArchiveObject[]> {
  return async () => Object.entries(times).map(([key, t]) => ({ key, lastModified: t == null ? null : new Date(t) }));
}

async function vote(bufA: Buffer, bufB: Buffer, uploads = listing({})) {
  const base = pickZipSource(PERIOD, REF, undefined, [KEY_B, KEY_A], null);
  expect(base.source).toMatchObject({ key: KEY_A }); // the old pick: first by name
  const bufs: Record<string, Buffer> = { [KEY_A]: bufA, [KEY_B]: bufB };
  return pickPeriodZipByVote(base, periodAnchorWeek({ refDate: REF }), async k => bufs[k], uploads);
}

async function vote3(bufs: Record<string, Buffer>, uploads: () => Promise<ArchiveObject[]>) {
  const base = pickZipSource(PERIOD, REF, undefined, [KEY_C, KEY_B, KEY_A], null);
  return pickPeriodZipByVote(base, periodAnchorWeek({ refDate: REF }), async k => bufs[k], uploads);
}

describe('History rebuild picks a period\'s zip by the week it was read (CIV-4374, History B)', () => {
  it('the anchor week: a vote-picked sidecar\'s weekStart, else the Monday on or before refDate', () => {
    expect(periodAnchorWeek({ refDate: REF })).toBe('20260216');
    expect(periodAnchorWeek({ refDate: '20260216' })).toBe('20260216');
    expect(periodAnchorWeek({ refDate: REF, refDateQuality: { pickedBy: 'vote', weekStart: '20260209' } })).toBe('20260209');
  });

  it('two zips, only the second by name runs the anchor week: it is picked, with its bytes and its vote logged', async () => {
    const january = await gtfsZip('20260101', '20260131', 5);
    const february = await gtfsZip('20260201', '20260331', 3);
    const { pick, buf, votes } = await vote(january, february);
    expect(pick.source).toEqual({ kind: 'r2', key: KEY_B, why: 'vote: the zip in force in the week of 20260216 (2 of 2)' });
    expect(pick.candidates).toEqual([KEY_B]);
    expect(buf).toBe(february);
    expect(votes).toEqual([
      { key: KEY_A, sha256: zipSha256(january), trips: 0, inForce: false },
      { key: KEY_B, sha256: zipSha256(february), trips: 21, inForce: true },
    ]);
  });

  it('both run the anchor week: the one with more trips wins', async () => {
    const { pick } = await vote(await gtfsZip('20260201', '20260331', 4), await gtfsZip('20260201', '20260331', 3));
    expect(pick.source).toMatchObject({ key: KEY_A, why: 'vote: the zip in force in the week of 20260216 (1 of 2)' });
  });

  it('a tie reads the newest upload among the tied zips, whether it is first or last by name (CIV-5805)', async () => {
    const x = await gtfsZip('20260201', '20260331', 3, 'x');
    const y = await gtfsZip('20260201', '20260331', 3, 'y');
    const last = await vote(x, y, listing({ [KEY_A]: 1000, [KEY_B]: 2000 }));
    expect(last.pick.source).toEqual({ kind: 'r2', key: KEY_B, why: `vote tie between 2 zips in force in the week of 20260216; newest upload ${KEY_B} (CIV-5805)` });
    expect(last.pick.candidates).toEqual([KEY_B]);
    expect(last.buf).toBe(y);
    const first = await vote(x, y, listing({ [KEY_A]: 3000, [KEY_B]: 2000 }));
    expect(first.pick.source).toMatchObject({ key: KEY_A });
    expect(first.buf).toBe(x);
  });

  it('a tie with no upload times, or equal ones, keeps the period', async () => {
    const x = await gtfsZip('20260201', '20260331', 3, 'x');
    const y = await gtfsZip('20260201', '20260331', 3, 'y');
    for (const uploads of [listing({}), listing({ [KEY_A]: null, [KEY_B]: 2000 }), listing({ [KEY_A]: 2000, [KEY_B]: 2000 })]) {
      const { pick, buf } = await vote(x, y, uploads);
      expect(pick.source).toBeNull();
      expect(pick.reason).toBe(VOTE_TIE_NO_ORDER);
      expect(buf).toBeUndefined();
    }
  });

  it('a zip that lost the vote is never picked, even as the newest upload', async () => {
    const lost = await gtfsZip('20260201', '20260331', 2, 'lost');
    const x = await gtfsZip('20260201', '20260331', 3, 'x');
    const y = await gtfsZip('20260201', '20260331', 3, 'y');
    const { pick } = await vote3({ [KEY_A]: x, [KEY_B]: y, [KEY_C]: lost }, listing({ [KEY_A]: 1000, [KEY_B]: 2000, [KEY_C]: 9000 }));
    expect(pick.source).toMatchObject({ key: KEY_B });
    expect(pick.candidates).toEqual([KEY_B]);
    const outOfWeek = await gtfsZip('20260101', '20260131', 9, 'old');
    const notInForce = await vote3({ [KEY_A]: x, [KEY_B]: y, [KEY_C]: outOfWeek }, listing({ [KEY_A]: 3000, [KEY_B]: 2000, [KEY_C]: 9000 }));
    expect(notInForce.pick.source).toMatchObject({ key: KEY_A });
  });

  it('no tie: the listing is never read', async () => {
    const { pick } = await vote(await gtfsZip('20260201', '20260331', 4), await gtfsZip('20260201', '20260331', 3), async () => { throw new Error('listed'); });
    expect(pick.source).toMatchObject({ key: KEY_A });
  });

  it('neither runs the anchor week: no pick (the period is kept)', async () => {
    const { pick } = await vote(await gtfsZip('20260101', '20260131', 3), await gtfsZip('20260401', '20260430', 3));
    expect(pick.source).toBeNull();
    expect(pick.reason).toBe(VOTE_NO_COVER);
  });
});

// The upload gate: an already re-read period whose zip was picked by vote.
const ENV_ON = { ATLAS_HISTORY_V2: '1' };
const SLUG = 'acme';
const P = '20270102';
const KEY = `history-v2/${SLUG}/${P}.json`;
const READ: ReadFeed = { feedSha256: 'a'.repeat(64), mainZipSha256: 'b'.repeat(64) };
const quality = { holiday: false, reason: 'r', tripsOnRef: 100, medianTrips: 100, pickedBy: 'vote', weekStart: '20261228' };
const sidecar = (sunMidday: number, reading: boolean) => JSON.stringify({
  version: 2, slug: SLUG, periodKey: P, refDate: '20261230', refDateQuality: quality,
  routes: { B35: { rep: { h: 8 }, sun: { h: sunMidday } } }, ...(reading ? { reading: 'mainStretch' } : {}),
});

class FakeRemote implements Remote {
  store = new Map<string, string>();
  overwritten: string[] = [];
  peek = async (key: string) => this.store.get(key) ?? null;
  sink = {
    put: async (key: string, body: string): Promise<PutResult> => {
      const ex = this.store.get(key);
      if (ex != null) return ex === body ? 'unchanged' : 'conflict';
      this.store.set(key, body);
      return 'written';
    },
  };
  overwrite = async (key: string, body: string) => { this.overwritten.push(key); this.store.set(key, body); };
}

/** Published Sunday midday 8, rebuilt 12; sources.json (beside the zip folder) says the fetch picked the zip by vote. */
async function upload(opts: { alreadyRead: boolean; approve: boolean; write: boolean }) {
  const root = mkdtempSync(join(tmpdir(), 'hist-votepick-'));
  const dir = join(root, 'full-rebuild');
  mkdirSync(join(dir, 'history-v2', SLUG), { recursive: true });
  const rebuilt = sidecar(12, true);
  writeFileSync(join(dir, KEY), rebuilt);
  mkdirSync(dirname(join(dir, readFeedPath(SLUG, P))), { recursive: true });
  writeFileSync(join(dir, readFeedPath(SLUG, P)), JSON.stringify(READ));
  mkdirSync(join(root, 'zips'));
  writeFileSync(join(root, 'zips', `${P}.zip`), 'zip');
  writeFileSync(join(root, 'sources.json'), JSON.stringify({ slug: SLUG, periods: [
    { periodKey: P, pickedBy: 'vote', zip: { kind: 'r2', key: 'k', why: 'vote: ...' } },
    { periodKey: '20270109', zip: null, kept: VOTE_TIE_NO_ORDER, reason: VOTE_TIE_NO_ORDER },
  ] }));
  const r = new FakeRemote();
  const published = sidecar(8, opts.alreadyRead);
  r.store.set(KEY, published);
  const lines: string[] = [];
  const argv = ['--slug', SLUG, '--dir', dir, '--zip-dir', join(root, 'zips'), '--replace-approved', 'CIV-4374', ...(opts.approve ? ['--approve-vote-reread'] : []), ...(opts.write ? ['--write'] : [])];
  const code = await runUpload({ log: l => lines.push(l), argv, env: ENV_ON, makeRemote: async () => r });
  return { code, lines, r, published, rebuilt };
}

describe('an already re-read period picked by vote needs the opt-in (CIV-4374, History B)', () => {
  it('without --approve-vote-reread: KEPT PUBLISHED "vote pick needs approval", never written', async () => {
    for (const write of [false, true]) {
      const { code, lines, r, published } = await upload({ alreadyRead: true, approve: false, write });
      expect(code).toBe(0);
      expect(lines).toContainEqual(`KEPT PUBLISHED: ${KEY} (${VOTE_PICK_NEEDS_APPROVAL}; 1 field(s) differ from the rebuild)`);
      expect(r.store.get(KEY)).toBe(published);
      expect(r.overwritten).toEqual([]);
    }
  });

  it('with --approve-vote-reread: replaced, backed up', async () => {
    const { code, lines, r, published, rebuilt } = await upload({ alreadyRead: true, approve: true, write: true });
    expect(code).toBe(0);
    expect(lines.join('\n')).toContain(voteRereadReason(1));
    expect(r.overwritten).toEqual([KEY]);
    expect(r.store.get(KEY)).toBe(rebuilt);
    expect(r.store.get(replacementBackupKey('CIV-4374', KEY, published))).toBe(published);
  });

  it('a period never re-read follows the normal path, opt-in or not', async () => {
    const { code, lines, r, rebuilt } = await upload({ alreadyRead: false, approve: false, write: true });
    expect(code).toBe(0);
    expect(lines.join('\n')).toContain('main-stretch re-read, 1 route field(s) differ');
    expect(r.store.get(KEY)).toBe(rebuilt);
  });

  it('a period the vote could not pick is listed as kept, not rebuilt', async () => {
    const { lines } = await upload({ alreadyRead: true, approve: false, write: false });
    expect(lines).toContainEqual(`KEPT PUBLISHED: history-v2/${SLUG}/20270109.json (${VOTE_TIE_NO_ORDER}; not rebuilt)`);
  });

  it('without approval the check refuses; with it a top-level change is still kept', () => {
    const old = sidecar(8, true);
    expect(checkRereadReplacement(old, sidecar(12, true), READ, { approved: false })).toMatchObject({ ok: false, refusal: 'already-read', reason: VOTE_PICK_NEEDS_APPROVAL });
    const moved = sidecar(12, true).replace('"refDate":"20261230"', '"refDate":"20261231"');
    expect(checkRereadReplacement(old, moved, READ, { approved: true })).toMatchObject({ ok: false, refusal: 'already-read' });
  });
});
