/**
 * CIV-7517: where two agencies' files hold the same route with the same trips, Atlas shows it once, under the agency that runs it, or under the one
 * whose file has all the trips if both do. If that file has ended it goes under the other; if the trips differ or both have ended, both show it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { readFeedTables } from '../feedDates';
import { publishedRouteNumber } from '../../shared/publishedRouteNumber';
import { lineNumber } from '../lineNumber';
import { holdOf, restoreLiveFiles, saveBeforeRun, settleShownOnce } from '../refresh/settleShownOnce';
import { evaluateAgency, lostLines, type ArtifactSummary } from '../releaseDiff';
import { hidesRoute, readRouteCopy, shownElsewhere, shownOncePairs, shownOnceVerdict, type ShownOnceAgency } from '../shownOnce';

const agency = (slug: string) => JSON.parse(readFileSync(join(import.meta.dirname, `../../config/agencies/${slug}.json`), 'utf8')) as ShownOnceAgency;

/** A timetable with one line per trip: route, first stop's time, last stop. Every trip runs on weekdays, starting at stop A. */
async function zip(end: string, trips: Array<[route: string, start: string, to?: string]>, start = '20261201'): Promise<Buffer> {
  const z = new JSZip();
  z.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\n1,Demo,http://example.com,America/Los_Angeles\n');
  z.file('routes.txt', `route_id,agency_id,route_short_name,route_type\n${[...new Set(trips.map(t => t[0]))].map(r => `r${r},1,${r},3`).join('\n')}\n`);
  z.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,${start},${end}\n`);
  z.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\nA,A,38.5500,-121.4500\nB,B,38.5400,-121.7500\nC,C,38.6000,-121.6000\n');
  z.file('trips.txt', `route_id,service_id,trip_id\n${trips.map((t, i) => `r${t[0]},wk,t${i}`).join('\n')}\n`);
  z.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${trips.flatMap((t, i) => [`t${i},${t[1]},${t[1]},A,1`, `t${i},23:00:00,23:00:00,${t[2] ?? 'B'},2`]).join('\n')}\n`);
  return z.generateAsync({ type: 'nodebuffer' });
}

const ALL: Array<[string, string]> = [['138', '06:07:00'], ['138', '07:10:00'], ['138', '08:07:00']];
const SOME = ALL.slice(0, 2);
const verdict = async (usual: Buffer, other: Buffer, today: string, route = '138') => shownOnceVerdict(await readRouteCopy(usual, route, today), await readRouteCopy(other, route, today), today);

interface Demo extends ShownOnceAgency { zip: Buffer }
const pair = (usualZip: Buffer, otherZip: Buffer, hidden: { usual?: string[]; other?: string[] } = { other: ['138'] }): [Demo, Demo] => [
  { slug: 'usual', zip: usualZip, ...(hidden.usual ? { excludeRouteShortNames: hidden.usual } : {}) },
  { slug: 'other', zip: otherZip, shownUnder: { 138: 'usual' }, ...(hidden.other ? { excludeRouteShortNames: hidden.other } : {}) },
];
const settle = async (agencies: Demo[], today: string, opts: { refreshed?: string[]; fails?: string[]; noLive?: boolean } = {}) => {
  const before = structuredClone(agencies.map(({ slug, excludeRouteShortNames }) => ({ slug, excludeRouteShortNames })));
  const steps: string[] = [];
  const result = await settleShownOnce(agencies, new Set(opts.refreshed ?? agencies.map(a => a.slug)), {
    zipOf: async a => a.zip, todayYmd: () => today,
    rebuild: async a => { steps.push(`${a.slug} ${hidesRoute(a, '138') ? 'without' : 'with'}`); return !opts.fails?.includes(a.slug); },
    keepLive: async a => { if (opts.noLive) return false; steps.push(`${a.slug} kept live`); a.excludeRouteShortNames = before.find(b => b.slug === a.slug)!.excludeRouteShortNames; return true; },
  });
  return { ...result, steps, shows: agencies.filter(a => !hidesRoute(a, '138')).map(a => a.slug) };
};

describe('which agency a shared route shows under (CIV-7517)', () => {
  it('both files current and the trips match: the usual agency, whose file may have more trips', async () => {
    expect((await verdict(await zip('20270102', ALL), await zip('20270630', SOME), '20261228')).show).toBe('usual');
  });
  it('the 138 once Sacramento\'s file has ended on January 2: Yolobus only', async () => {
    const [sac, yolo] = [await zip('20270102', ALL), await zip('20270630', SOME)];
    expect((await verdict(sac, yolo, '20270102')).show).toBe('usual');
    expect((await verdict(sac, yolo, '20270103')).show).toBe('other');
  });
  it('the hidden copy\'s file has ended: the usual agency', async () => {
    expect((await verdict(await zip('20270630', ALL), await zip('20270102', SOME), '20270103')).show).toBe('usual');
  });
  it('one trip moved, sent elsewhere or missing in one file: both, and it says which', async () => {
    const usual = await zip('20270630', ALL);
    for (const trip of [['138', '07:15:00'], ['138', '07:10:00', 'C']] as Array<[string, string, string?]>) {
      const v = await verdict(usual, await zip('20270630', [ALL[0], trip]), '20261228');
      expect(v).toMatchObject({ show: 'both', why: expect.stringContaining(`${trip[1].slice(0, 5)} trip on 20261228`) });
    }
    expect((await verdict(await zip('20270630', [['1', '06:07:00']]), usual, '20261228')).show).toBe('both');
  });
  // Citylink Edmond's own file leaves the number blank and names its routes "Route 1" and "Route 100X Expresslink"; Embark's copy has "1" and "100X".
  it('a file that gives the number only in the route\'s name is matched, and can leave the route off', async () => {
    const byName = await JSZip.loadAsync(await zip('20270630', [['100X', '06:07:00'], ['2', '07:10:00']]));
    byName.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\nr100X,1,,Route 100X Expresslink,3\nr2,1,,Route 2,3\nx,1,,Special Event,3\n');
    const named = await byName.generateAsync({ type: 'nodebuffer' });
    expect((await verdict(named, await zip('20270630', [['100X', '06:07:00']]), '20261228', '100X')).show).toBe('usual');
    expect((await readFeedTables(named, ['100X'])).trips.map(t => t.route_id)).toEqual(['r2']);
    expect([{ route_long_name: 'Special Event' }, { route_short_name: 'A', route_long_name: 'Route 7' }, { route_long_name: 'Route to Downtown' }].map(publishedRouteNumber)).toEqual(['', 'A', '']);
  });
  it('two buses at the same minute need two in the other file', async () => {
    expect((await verdict(await zip('20270630', ALL), await zip('20270630', [ALL[0], ALL[0]]), '20261228')).show).toBe('both');
  });
  it('both files ended: both', async () => {
    expect((await verdict(await zip('20270102', ALL), await zip('20270102', SOME), '20270201')).show).toBe('both');
  });
  it('no day in common yet: both', async () => {
    expect((await verdict(await zip('20270630', ALL, '20270401'), await zip('20270302', SOME), '20261228')).show).toBe('both');
  });
});

describe('moving a shared route after a refresh', () => {
  it('changes nothing while the usual agency still has every trip', async () => {
    const r = await settle(pair(await zip('20270102', ALL), await zip('20270630', SOME)), '20261228');
    expect(r).toMatchObject({ steps: [], shows: ['usual'], toLookAt: [], neither: [] });
  });
  it('gives it to the other agency when the usual file ends, and back when a new one is in, always adding before removing', async () => {
    const agencies = pair(await zip('20270102', ALL), await zip('20270630', SOME));
    const gone = await settle(agencies, '20270104');
    expect(gone).toMatchObject({ steps: ['other with', 'usual without'], shows: ['other'], toLookAt: [], neither: [] });
    agencies[0].zip = await zip('20270630', ALL);
    const back = await settle(agencies, '20270111');
    expect(back).toMatchObject({ steps: ['usual with', 'other without'], shows: ['usual'], neither: [] });
  });
  it('checks the pair when only one of the two was refreshed', async () => {
    for (const slug of ['usual', 'other']) {
      const r = await settle(pair(await zip('20270102', ALL), await zip('20270630', SOME)), '20270104', { refreshed: [slug] });
      expect(r.shows).toEqual(['other']);
    }
    expect((await settle(pair(await zip('20270102', ALL), await zip('20270630', SOME)), '20270104', { refreshed: ['ttc'] })).steps).toEqual([]);
  });
  it('shows both and names the route when a trip differs', async () => {
    const r = await settle(pair(await zip('20270630', ALL), await zip('20270630', [['138', '09:00:00']])), '20261228');
    expect(r).toMatchObject({ steps: ['other with'], shows: ['usual', 'other'], neither: [] });
    expect(r.toLookAt).toEqual([expect.stringContaining('route 138 (usual and other): shown under usual and other')]);
  });
  it('a failed build leaves the route under both or where it was, never under neither', async () => {
    const zips = [await zip('20270102', ALL), await zip('20270630', SOME)] as const;
    expect(await settle(pair(...zips), '20270104', { fails: ['other'] })).toMatchObject({ shows: ['usual'], neither: [] });
    expect(await settle(pair(...zips), '20270104', { fails: ['usual'] })).toMatchObject({ shows: ['usual', 'other'], neither: [] });
  });
  it('keeps both agencies on their live files, and lets the rest go out, when the usual file lost the route and the other can\'t be built with it', async () => {
    const other: Demo = { slug: 'elsewhere', zip: await zip('20270630', ALL) };
    const r = await settle([...pair(await zip('20270630', [['1', '06:07:00']]), await zip('20270630', SOME)), other], '20261228', { fails: ['other'] });
    expect(r).toMatchObject({ steps: ['other with', 'usual kept live', 'other kept live'], keptLive: ['usual', 'other'], neither: [] });
    expect(r.toLookAt).toEqual([expect.stringContaining('would have been under neither agency')]);
  });
  it('puts back every agency joined to the two by another shared route', async () => {
    const [usual, other] = pair(await zip('20270630', [['1', '06:07:00']]), await zip('20270630', SOME));
    const third: Demo = { slug: 'third', zip: await zip('20270630', [['1', '06:07:00']]), shownUnder: { 1: 'usual' }, excludeRouteShortNames: ['1'] };
    expect((await settle([usual, other, third], '20261228', { fails: ['other'] })).keptLive).toEqual(['usual', 'other', 'third']);
  });
  // A release has no copy of an agency's trips or stop details (release-my7d9l1s, Yolobus), so those come from before the run, like a timetable it lacks.
  it('puts an agency\'s files back as they were before the run, all or none', async () => {
    const { AGENCY_ARTIFACT_SUFFIXES } = await import('../runArtifacts');
    const notInRelease = ['-trips', '-stops-meta', '-timetable'], held = 'atlas/releases/release-aaaaaaaa/agencies/sacrt';
    const files = new Map<string, string>([['atlas/release.json', JSON.stringify({ releaseId: 'release-bbbbbbbb', agencyPrefix: 'atlas/releases/release-bbbbbbbb/agencies', agencyReuse: { sacrt: 'release-aaaaaaaa' } })]]);
    for (const s of AGENCY_ARTIFACT_SUFFIXES) { files.set(`atlas/sacrt${s}.json`, `before${s}`); if (!notInRelease.includes(s)) files.set(`${held}${s}.json`, `live${s}`); }
    const store = { get: async (k: string) => files.get(k) ?? null, put: async (k: string, body: string) => { files.set(k, body); } };
    const saved = await saveBeforeRun('sacrt', store.get);
    for (const s of AGENCY_ARTIFACT_SUFFIXES) files.set(`atlas/sacrt${s}.json`, `new${s}`);
    expect(await restoreLiveFiles('sacrt', {}, store)).toBe(false);
    expect(files.get('atlas/sacrt.json')).toBe('new');
    expect(await restoreLiveFiles('sacrt', saved, store)).toBe(true);
    for (const s of AGENCY_ARTIFACT_SUFFIXES) expect(files.get(`atlas/sacrt${s}.json`)).toBe(`${notInRelease.includes(s) ? 'before' : 'live'}${s}`);
  });
  it('keeps the live release\'s own timetable over the shared one a failed update left', async () => {
    const files = new Map<string, string>([['atlas/release.json', JSON.stringify({ releaseId: 'release-bbbbbbbb', agencyPrefix: 'atlas/releases/release-bbbbbbbb/agencies' })],
      ['atlas/sacrt-timetable.json', 'shared'], ['atlas/releases/release-bbbbbbbb/agencies/sacrt-timetable.json', 'live']]);
    expect((await saveBeforeRun('sacrt', async k => files.get(k) ?? null))['-timetable']).toBe('live');
    expect(await saveBeforeRun('sacrt', async () => null)).toEqual({});
  });
  it('remembers that a newer file is held when the file on the map is built again', () => {
    expect(holdOf({ slug: 'sacrt', refusedSince: '20270103', refusedFeedSha256: 'abc', feedRefreshStatus: 'refused', lastFeedExpiry: '20270102' } as never)).toEqual({ refusedSince: '20270103', refusedFeedSha256: 'abc', feedRefreshStatus: 'refused' });
    expect(holdOf({})).toEqual({});
  });
  it('stops the release only when those live files can\'t be put back', async () => {
    const r = await settle(pair(await zip('20270630', [['1', '06:07:00']]), await zip('20270630', SOME)), '20261228', { fails: ['other'], noLive: true });
    expect(r.neither).toEqual([{ slug: 'usual', text: expect.stringContaining('under neither agency') }]);
  });
  it('leaves the pair as it was when a file can\'t be read, and says so', async () => {
    const r = await settle(pair(Buffer.from('not a zip'), await zip('20270630', SOME)), '20261228');
    expect(r).toMatchObject({ steps: [], shows: ['usual'] });
    expect(r.toLookAt).toEqual([expect.stringContaining('not checked')]);
  });
  it('keeps the agency\'s other left-out routes', async () => {
    const agencies = pair(await zip('20270102', ALL), await zip('20270630', SOME), { usual: ['9'], other: ['7', '138'] });
    await settle(agencies, '20270104');
    expect(agencies.map(a => a.excludeRouteShortNames)).toEqual([['9', '138'], ['7']]);
  });
});

describe('the release gate, for a route moved to the other agency (CIV-7883)', () => {
  const lines = ['40', '41', '42', '43', '138'];
  const summary = (names: string[]): ArtifactSummary => ({
    counts: { stops: 900, stopPoints: 900, routes: names.length, lines: names.length }, modes: ['Bus'], contentHash: names.join(), routeSignatures: names.map(l => `${l}|0,0|1,1`),
    lineRouteIds: Object.fromEntries(names.map(l => [l, [`r${l}`]])), weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
  });
  const agencies = (hidden: { yolobus?: string[]; sacrt?: string[] }) => [
    { slug: 'yolobus', shownUnder: { 138: 'sacrt' }, ...(hidden.yolobus ? { excludeRouteShortNames: hidden.yolobus } : {}) },
    { slug: 'sacrt', ...(hidden.sacrt ? { excludeRouteShortNames: hidden.sacrt } : {}) },
  ];
  const gate = (slug: string, hidden: Parameters<typeof agencies>[0], next: string[]) =>
    evaluateAgency({ slug, live: summary(lines), next: summary(next), service: { shownElsewhere: shownElsewhere(slug, agencies(hidden)) }, allowMissingLive: true }, [], '20270103')
      .filter(f => f.flag === 'line-lost').map(f => [f.level, f.message]);
  const without = (...gone: string[]) => lines.filter(l => !gone.includes(l));

  it('passes Yolobus without its 138 while Sacramento RT shows it, and lists it', () => {
    expect(gate('yolobus', { yolobus: ['138'] }, without('138'))).toEqual([['yellow', expect.stringContaining('138 left out here on purpose, shown under sacrt')]]);
  });
  it('passes Sacramento RT without it once Yolobus shows it', () => {
    expect(gate('sacrt', { sacrt: ['138'] }, without('138'))).toEqual([['yellow', expect.stringContaining('shown under yolobus')]]);
  });
  it('legitimate: still holds any other lost line, beside the 138 too', () => {
    expect(gate('yolobus', { yolobus: ['138'] }, without('138', '42'))).toEqual(expect.arrayContaining([['red', expect.stringContaining('42 not in the feed')]]));
    expect(gate('yolobus', { yolobus: ['138', '42'] }, without('42')).map(f => f[0])).toEqual(['red']);
  });
  it('legitimate: still holds the 138 when neither agency would show it, or its own agency lost it while meant to show it', () => {
    for (const hidden of [{ yolobus: ['138'], sacrt: ['138'] }, {}]) expect(gate('yolobus', hidden, without('138')).map(f => f[0])).toEqual(['red']);
  });
  it('legitimate: needs all three: named as shared, left out here, and shown by the other agency', () => {
    const passes = (shared: boolean, leftOut: boolean, shownThere: boolean) => {
      const both = [
        { slug: 'yolobus', ...(shared ? { shownUnder: { 138: 'sacrt' } } : {}), ...(leftOut ? { excludeRouteShortNames: ['138'] } : {}) },
        { slug: 'sacrt', ...(shownThere ? {} : { excludeRouteShortNames: ['138'] }) },
      ];
      return evaluateAgency({ slug: 'yolobus', live: summary(lines), next: summary(without('138')), service: { shownElsewhere: shownElsewhere('yolobus', both) }, allowMissingLive: true }, [], '20270103')
        .every(f => f.flag !== 'line-lost' || f.level !== 'red');
    };
    const YES_NO = [true, false];
    const passing = YES_NO.flatMap(a => YES_NO.flatMap(b => YES_NO.map(c => [a, b, c]))).filter(([a, b, c]) => passes(a, b, c));
    expect(passing).toEqual([[true, true, true]]);
  });
  it("knows Citylink Edmond's routes, whose short names are blank, by the number in their long names", () => {
    const edmond = { ...summary(['6049', '6053', '40']), lineRouteIds: { 6049: ['6049'], 6053: ['6053'], 40: ['r40'] }, lineLongNames: { 6049: 'Route 1', 6053: 'Route 100X Expresslink', 40: 'Route 9' } };
    expect(['6049', '6053', '40'].map(line => lineNumber(edmond, line))).toEqual(['1', '100X', '40']);
    expect(lostLines(edmond, summary(['40']), { shownElsewhere: { 1: 'embark' } }).map(l => [l.line, l.pass])).toEqual([['6049', 'shown-elsewhere'], ['6053', undefined]]);
  });
  it('is not looked for later as a line out for a holiday', () => {
    expect(lostLines(summary(lines), summary(without('138')), { shownElsewhere: { 138: 'sacrt' } })).toEqual([{ line: '138', text: expect.any(String), pass: 'shown-elsewhere' }]);
  });
});

describe('the configs', () => {
  it('names the 138 as a route Yolobus and Sacramento RT share, and at least one of them shows it', () => {
    expect(shownOncePairs([agency('yolobus')])).toEqual([{ route: '138', usual: 'sacrt', other: 'yolobus' }]);
    expect(['yolobus', 'sacrt'].filter(slug => !hidesRoute(agency(slug), '138')).length).toBeGreaterThan(0);
  });
});
