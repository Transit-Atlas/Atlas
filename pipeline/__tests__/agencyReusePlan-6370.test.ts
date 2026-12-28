import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { planAgencyReuse, stampFree } from '../agencyReusePlan';
import { agencyKeysStillServed, pointerReferencedIds } from '../releasePrune';
import { agencySlugOfFile } from '../../shared/agencyReuse';
import { agencyReuseEnabled } from '../../shared/rules/flags';

const stamped = (id: string, body: Record<string, unknown>) => JSON.stringify({ ...body, atlasReleaseId: id });
const sources = (files: Record<string, string>) => ({
  list: async (prefix: string) => Object.keys(files).filter(k => k.startsWith(`${prefix}/`)).map(k => k.slice(prefix.length + 1)),
  get: async (key: string) => files[key] ?? null,
  runWithConcurrency: async <T,>(tasks: Array<() => Promise<T>>) => Promise.all(tasks.map(t => t())),
});
const built = (files: Record<string, string>) => new Map(Object.entries(files).map(([k, v]) => [k, () => v] as const));

describe('CIV-6370 phase 2: agency reuse plan', () => {
  it('names the agency each agencies/ file belongs to', () => {
    expect(agencySlugOfFile('ttc.json')).toBe('ttc');
    expect(agencySlugOfFile('ttc-day-weekday.json')).toBe('ttc');
    expect(agencySlugOfFile('ttc-stop-edges.json')).toBe('ttc');
    expect(agencySlugOfFile('go-transit-stretches.json')).toBe('go-transit');
    expect(agencySlugOfFile('readme.txt')).toBeNull();
  });

  it('leaves the release stamp out of the comparison', () => {
    expect(stampFree(stamped('release-a', { x: 1 }))).toBe(stampFree(stamped('release-b', { x: 1 })));
    expect(stampFree(stamped('release-a', { x: 1 }))).not.toBe(stampFree(stamped('release-a', { x: 2 })));
    // Each build stamps its own commit and run (buildStamp): those never make a file differ; the feed it was read from does.
    const built = (commit: string, runId: string, feed: string) => JSON.stringify({ builtFrom: { commit, runId, feed }, x: 1 });
    expect(stampFree(built('aaa', '1', 'f1'))).toBe(stampFree(built('bbb', '2', 'f1')));
    expect(stampFree(built('aaa', '1', 'f1'))).not.toBe(stampFree(built('aaa', '1', 'f2')));
  });

  it('reuses an unchanged agency from the live release, keeps an older holder, and sends a changed one', async () => {
    const live = { releaseId: 'release-live', agencyPrefix: 'atlas/releases/release-live/agencies', agencyReuse: { yrt: 'release-old' } };
    const r2 = {
      'atlas/releases/release-live/agencies/ttc.json': stamped('release-live', { a: 1 }),
      'atlas/releases/release-live/agencies/ttc-stops.json': stamped('release-live', { s: 1 }),
      'atlas/releases/release-live/agencies/mbta.json': stamped('release-live', { a: 1 }),
      'atlas/releases/release-old/agencies/yrt.json': stamped('release-old', { y: 1 }),
    };
    const plan = await planAgencyReuse(built({
      'ttc.json': stamped('release-new', { a: 1 }),
      'ttc-stops.json': stamped('release-new', { s: 1 }),
      'mbta.json': stamped('release-new', { a: 2 }),
      'yrt.json': stamped('release-new', { y: 1 }),
    }), live, sources(r2));
    expect(plan.reuse).toEqual({ ttc: 'release-live', yrt: 'release-old' });
    expect(plan.send).toEqual(['mbta.json']);
    expect(plan.kept).toBe(3);
  });

  it('sends an agency whose file set changed or can not be read, and everything with no live pointer', async () => {
    const live = { releaseId: 'release-live', agencyPrefix: 'atlas/releases/release-live/agencies' };
    const r2 = { 'atlas/releases/release-live/agencies/ttc.json': stamped('release-live', { a: 1 }), 'atlas/releases/release-live/agencies/mbta.json': 'not json' };
    const files = { 'ttc.json': stamped('n', { a: 1 }), 'ttc-stops.json': stamped('n', {}), 'mbta.json': stamped('n', {}) };
    const plan = await planAgencyReuse(built(files), live, sources(r2));
    expect(plan.reuse).toEqual({});
    expect(plan.send).toEqual(['mbta.json', 'ttc-stops.json', 'ttc.json']);
    expect((await planAgencyReuse(built(files), null, sources(r2))).send).toHaveLength(3);
  });

  it('is off unless ATLAS_AGENCY_REUSE is exactly 1', () => {
    expect(agencyReuseEnabled(undefined)).toBe(false);
    expect(agencyReuseEnabled('')).toBe(false);
    expect(agencyReuseEnabled('true')).toBe(false);
    expect(agencyReuseEnabled('1')).toBe(true);
  });
});

describe('CIV-6370 phase 2: the switch reaches every job that uploads a release', () => {
  type Step = { run?: string; env?: Record<string, string> };
  const SWITCH = '${{ vars.AGENCY_REUSE }}';
  // CIV-7610: the build decides what an upload sends, and --upload-built only sends that.
  /** The workflows that build a release to upload, once per step, and those whose step doesn't take the switch. `run` may be one line or a block. */
  const uploads = (workflows: Record<string, string>) => {
    const found = Object.entries(workflows).flatMap(([file, text]) =>
      Object.values((load(text) as { jobs?: Record<string, { steps?: Step[] }> }).jobs ?? {}).flatMap(job => job.steps ?? [])
        .filter(step => (step.run ?? '').replace(/\\\n\s*/g, ' ').split('\n')
          .some(line => !/^\s*#/.test(line) && /npm run build-pmtiles\b|pipeline\/build-pmtiles\.ts\b/.test(line) && !/--dry-run|--upload-built/.test(line)))
        .map(step => ({ file, takesIt: step.env?.ATLAS_AGENCY_REUSE === SWITCH })));
    return { files: found.map(f => f.file).sort(), without: found.filter(f => !f.takesIt).map(f => f.file).sort() };
  };
  const dir = join(import.meta.dirname, '../../.github/workflows');
  const real = Object.fromEntries(readdirSync(dir).filter(f => /\.ya?ml$/.test(f)).map(f => [f, readFileSync(join(dir, f), 'utf8')]));

  it('each step that runs build-pmtiles without --dry-run takes the AGENCY_REUSE variable', () => {
    expect(uploads(real)).toEqual({ files: ['rebuild-release.yml', 'refresh-feeds.yml'], without: [] });
  });

  it('fails when either step loses it, or a new workflow uploads without it', () => {
    for (const file of ['rebuild-release.yml', 'refresh-feeds.yml']) {
      const lost = real[file].replace(`          ATLAS_AGENCY_REUSE: ${SWITCH}\n`, '');
      expect(lost).not.toBe(real[file]);
      expect(uploads({ ...real, [file]: lost }).without, file).toEqual([file]);
    }
    for (const run of ['run: npm run build-pmtiles', 'run: |\n          args=()\n          npm run build-pmtiles -- "${args[@]}"', 'run: |\n          npx tsx pipeline/build-pmtiles.ts \\\n            --allow-stale-data']) {
      expect(uploads({ ...real, 'new.yml': `jobs:\n  build:\n    steps:\n      - name: Build\n        ${run}\n` }).without, run).toEqual(['new.yml']);
    }
  });
});

describe('CIV-6370 phase 2: the prune keeps agency files still served', () => {
  it('keeps exactly the reused agencies of a pruned release', () => {
    const keys = ['atlas/releases/release-old/agencies/yrt.json', 'atlas/releases/release-old/agencies/yrt-day-weekday.json',
      'atlas/releases/release-old/agencies/ttc.json', 'atlas/releases/release-old/atlas.pmtiles'];
    const kept = agencyKeysStillServed(keys, [{ yrt: 'release-old' }, undefined, { ttc: 'release-other' }]);
    expect([...kept].sort()).toEqual(['atlas/releases/release-old/agencies/yrt-day-weekday.json', 'atlas/releases/release-old/agencies/yrt.json']);
  });

  it("doesn't count the live pointer's agencyReuse holders as releases it must keep whole", () => {
    const ids = pointerReferencedIds(JSON.stringify({ releaseId: 'release-live', pmtilesKey: 'atlas/releases/release-live/atlas.pmtiles', agencyReuse: { yrt: 'release-old' } }));
    expect([...ids]).toEqual(['release-live']);
  });
});
