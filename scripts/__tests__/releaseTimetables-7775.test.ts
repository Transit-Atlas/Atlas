/** CIV-7775: a release's routes are never read with another week's timetable. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planAgencyReuse } from '../../pipeline/agencyReusePlan';
import { copyTimetable, fetchBytes } from '../../pipeline/releaseTimetableFile';
import { readReleaseAgencies } from '../../pipeline/searchIndex';
import { agencySlugOfFile, TIMETABLE_SUFFIX } from '../../shared/agencyReuse';
import { readReleaseTimetable, sharedTimetableKey, sharedTimetableLine, type TimetablePointer } from '../../shared/releaseTimetable';

const release = (id: string, more: Partial<TimetablePointer> = {}): TimetablePointer => ({ releaseId: id, agencyPrefix: `atlas/releases/${id}/agencies`, agencyTimetables: 1, ...more });

/** A bucket after `week1` went live: the release's copies, and the shared files both weeks write. */
function bucket() {
  const files = new Map<string, string>();
  const publish = (p: TimetablePointer, week: string) => { for (const s of ['ttc', 'yrt']) files.set(`${p.agencyPrefix}/${s}${TIMETABLE_SUFFIX}.json`, `${s} ${week}`); };
  const refresh = (week: string) => { for (const s of ['ttc', 'yrt']) files.set(sharedTimetableKey(s), `${s} ${week}`); };
  const shared: string[] = [];
  const read = (p: TimetablePointer, slug: string) => readReleaseTimetable(p, slug, async k => files.get(k) ?? null, s => shared.push(s));
  return { files, publish, refresh, read, shared };
}

describe("a release's timetables (CIV-7775)", () => {
  it('stay the same after an update that fails, and after a rollback', async () => {
    const b = bucket(), one = release('release-one'), two = release('release-two');
    b.refresh('week 1'); b.publish(one, 'week 1');
    b.refresh('week 2'); // the update stopped here
    expect(await b.read(one, 'ttc')).toBe('ttc week 1');
    b.publish(two, 'week 2');
    expect(await b.read(two, 'ttc')).toBe('ttc week 2');
    expect(await b.read(one, 'ttc')).toBe('ttc week 1'); // rolled back
    expect(b.shared).toEqual([]);
  });

  it('are the old ones for an agency the new release keeps on its old map', async () => {
    const b = bucket(), one = release('release-one');
    b.publish(one, 'week 1'); b.refresh('week 2');
    const two = release('release-two', { agencyReuse: { yrt: 'release-one' } });
    b.publish(two, 'week 2');
    expect(await b.read(two, 'yrt')).toBe('yrt week 1');
  });

  it('come from the shared file only where the release has none, and the log says so', async () => {
    const b = bucket(), old = release('release-old', { agencyTimetables: undefined });
    b.refresh('week 2');
    expect(await b.read(old, 'ttc')).toBe('ttc week 2');
    expect(await b.read(release('release-two', { agencyReuse: { yrt: 'release-old' } }), 'yrt')).toBe('yrt week 2');
    expect(b.shared).toEqual(['ttc', 'yrt']);
    expect(sharedTimetableLine('release-old', b.shared)).toContain('2 agencies');
    // This release holds timetables and has none for the agency: the shared one is another week's.
    expect(await b.read(release('release-two'), 'ttc')).toBeNull();
    expect(b.shared).toHaveLength(2);
  });

  it("come from its own run for an older release a rebuild made", async () => {
    const b = bucket(), old = release('release-old', { agencyTimetables: undefined, sourcePrefix: 'atlas/runs/9' });
    b.refresh('week 2'); b.files.set('atlas/runs/9/ttc-timetable.json', 'ttc run 9');
    expect(await b.read(old, 'ttc')).toBe('ttc run 9');
    expect(await b.read(old, 'yrt')).toBe('yrt week 2');
    expect(b.shared).toEqual(['yrt']);
  });
});

describe('the build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'c7775-'));
  afterEach(() => { vi.unstubAllGlobals(); });

  it('stops when a timetable cannot be read, and leaves it out only when there is none', async () => {
    const answer = (status: number) => vi.stubGlobal('fetch', async () => new Response('x', { status }));
    answer(404);
    expect(await fetchBytes('https://x/a', () => 0)).toBeNull();
    answer(503);
    await expect(fetchBytes('https://x/a', () => 0, 2)).rejects.toThrow(/HTTP 503/);
    const to = join(dir, 'a.json');
    expect(await copyTimetable(to, [async () => null, async () => new TextEncoder().encode('{"v":1}'), async () => { throw new Error('not asked'); }])).toBe(true);
    expect(readFileSync(to, 'utf8')).toBe('{"v":1}');
    expect(await copyTimetable(join(dir, 'b.json'), [async () => null])).toBe(false);
  });

  it('never takes a timetable for an agency of its own', () => {
    rmSync(dir, { recursive: true, force: true });
    const d = mkdtempSync(join(tmpdir(), 'c7775-'));
    writeFileSync(join(d, 'ttc.json'), '{"features":[]}'); writeFileSync(join(d, 'ttc-timetable.json'), '{"v":1}');
    expect(readReleaseAgencies(d).map(a => a.slug)).toEqual(['ttc']);
    expect(agencySlugOfFile('ttc-timetable.json')).toBe('ttc');
    rmSync(d, { recursive: true, force: true });
  });

  it('sends an agency again when only its timetable changed, and not when nothing did', async () => {
    const live = release('release-one');
    const held: Record<string, string> = { 'ttc.json': '{"atlasReleaseId":"release-one","a":1}', 'ttc-timetable.json': '{"v":1}' };
    const plan = (timetable: string) => planAgencyReuse(
      new Map([['ttc.json', () => '{"atlasReleaseId":"release-two","a":1}'], ['ttc-timetable.json', () => timetable]]), live,
      { list: async () => Object.keys(held), get: async k => held[k.split('/').pop()!] ?? null, runWithConcurrency: t => Promise.all(t.map(f => f())) },
    );
    expect((await plan('{"v":1}')).reuse).toEqual({ ttc: 'release-one' });
    expect((await plan('{"v":2}')).send).toEqual(['ttc-timetable.json', 'ttc.json']);
  });
});

/** Every file that names a timetable file, and why it can't pair a release with the shared one. */
const KNOWN: Record<string, string> = {
  'mcp/diskStore.ts': 'reads a local folder',
  'mcp/macAgencies.ts': 'readReleaseTimetable; the rest is its own work folder',
  'mcp/gate/gate.ts': 'readReleaseTimetable; the rest is its own snapshot folder',
  'mcp/releaseMcpFiles.ts': 'readReleaseTimetable; the rest is its own work folder',
  'pipeline/build-pmtiles.ts': 'copies the shared one into the release',
  'pipeline/process-gtfs.ts': 'writes it',
  'pipeline/refresh/refreshAgency.ts': 'writes it',
  'pipeline/refresh/settleShownOnce.ts': 'readReleaseTimetable; the rest writes it back',
  'pipeline/reprocess-derived-artifacts.ts': 'writes it',
  'pipeline/restore-active-feeds.ts': 'writes it',
  'pipeline/runArtifacts.ts': 'the list of files written',
  'scripts/audit/card-compare.ts': 'readReleaseTimetable; the rest deletes its own downloads',
  'scripts/audit/check-sign-directions.ts': 'pairs it with the shared route file, never a release',
  'scripts/ops/add-timetables.ts': 'writes it, beside the shared route file',
  'scripts/ops/addTimetables.ts': 'the address add-timetables.ts writes',
  'scripts/ops/releaseCopy.ts': 'only tells one by its name: a release may have none for an agency, so its list is not short for that',
  'shared/agencyReuse.ts': 'the suffix',
  'shared/mcpSplitStore.ts': 'the names in a local folder',
  'shared/releaseTimetable.ts': 'the one function',
};
/** The file's name, or a list or constant that holds it: a loop over those reaches a timetable without naming one. */
const NAMES_ONE = /["'`}]-timetable(?:\.json)?["'`]|\b(?:TIMETABLE_SUFFIX|AGENCY_ARTIFACT_SUFFIXES|MCP_ROUTE_SIDECARS|AGENCY_FILE_SUFFIXES)\b/;
/** A shared timetable's address, however the slug and the suffix are written. */
const SHARED = /atlas\/\$\{[^}]+\}(?:-timetable\.json|\$\{TIMETABLE_SUFFIX\})/;

const unlisted = (files: Record<string, string>) => Object.entries(files)
  .filter(([file, text]) => NAMES_ONE.test(text) && !(file in KNOWN)).map(([file]) => file);
const pairsShared = (files: Record<string, string>) => Object.entries(files)
  .filter(([file, text]) => SHARED.test(text) && /agencyFileKey|agencyPrefix|release\.json|RELEASE_POINTER_KEY|sharedTimetableKey\(/.test(text) && file !== 'shared/releaseTimetable.ts').map(([file]) => file);
const callsSharedKey = (files: Record<string, string>) => Object.entries(files)
  .filter(([file, text]) => /sharedTimetableKey\(/.test(text) && !['pipeline/build-pmtiles.ts', 'shared/releaseTimetable.ts'].includes(file)).map(([file]) => file);

describe('every reader', () => {
  const files = Object.fromEntries(execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.ts', '*.tsx', '*.mjs', '*.js'], { encoding: 'utf8', maxBuffer: 64e6 }).split('\n')
    .filter(f => f && !/__tests__|\.test\./.test(f)).map(f => [f, (() => { try { return readFileSync(resolve(f), 'utf8'); } catch { return ''; } })()]));

  it("takes a release's timetable from readReleaseTimetable", () => {
    expect(unlisted(files), 'names a timetable file: read a release\'s through shared/releaseTimetable.ts, then list the file above with why').toEqual([]);
    expect(pairsShared(files), 'pairs a release with the shared timetable').toEqual([]);
    expect(callsSharedKey(files), 'only the build copies the shared timetable into a release').toEqual([]);
    expect(Object.keys(KNOWN).filter(f => !NAMES_ONE.test(files[f] ?? '')), 'no longer names one: take it off the list').toEqual([]);
  });

  it('is caught when a new one pairs them', () => {
    const bad = 'const p = agencyFileKey(release, slug); const t = get(`atlas/${slug}-timetable.json`);';
    expect(unlisted({ 'scripts/new.ts': bad })).toEqual(['scripts/new.ts']);
    expect(pairsShared({ 'scripts/new.ts': bad, 'scripts/audit/card-compare.ts': bad })).toHaveLength(2);
    for (const loop of ['TIMETABLE_SUFFIX', 'AGENCY_ARTIFACT_SUFFIXES', 'MCP_ROUTE_SIDECARS'])
      expect(unlisted({ 'scripts/new.ts': `for (const s of ${loop}) get(\`atlas/\${slug}\${s}.json\`)` })).toEqual(['scripts/new.ts']);
    expect(callsSharedKey({ 'scripts/new.ts': 'get(sharedTimetableKey(slug))' })).toEqual(['scripts/new.ts']);
  });

  it('that pairs a release with its timetable goes through the one function', () => {
    for (const f of ['mcp/releaseMcpFiles.ts', 'mcp/gate/gate.ts', 'mcp/macAgencies.ts', 'scripts/audit/card-compare.ts', 'scripts/corridors/build-local-stretches.ts', 'scripts/corridors/count-stretches.ts'])
      expect(files[f], f).toMatch(/await readReleaseTimetable\(/);
  });
});
