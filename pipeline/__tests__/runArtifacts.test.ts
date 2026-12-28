import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agencyStretchesKey, STRETCHES_SUFFIX } from '../../shared/rules/paths';
import { AGENCY_ARTIFACT_SUFFIXES, agencyUploadList, timetableUploadOn, uploadedArtifactSuffixes, parseRunPrefixArg, promoteRunArtifacts, promotedKey, runArtifactPrefix, stagedAgencySlugs } from '../runArtifacts';

// CIV-522: a rebuild stages its agency files under atlas/runs/<run id>/ and copies them to top-level
// only after the release is public.
describe('run prefix', () => {
  it('is atlas/runs/<run id>, and refuses anything that could reach top-level', () => {
    expect(runArtifactPrefix('40997616432')).toBe('atlas/runs/40997616432');
    expect(() => runArtifactPrefix('../x')).toThrow();
    expect(() => runArtifactPrefix('')).toThrow();
  });

  it('reads --run-prefix only under atlas/runs/', () => {
    expect(parseRunPrefixArg(['--write', '--run-prefix', 'atlas/runs/123'], '--run-prefix')).toBe('atlas/runs/123');
    expect(parseRunPrefixArg(['--source-prefix', 'atlas/runs/123/'], '--source-prefix')).toBe('atlas/runs/123');
    expect(parseRunPrefixArg(['--write'], '--run-prefix')).toBeNull();
    expect(() => parseRunPrefixArg(['--run-prefix', 'atlas'], '--run-prefix')).toThrow();
    expect(() => parseRunPrefixArg(['--run-prefix', 'atlas/runs'], '--run-prefix')).toThrow();
    expect(() => parseRunPrefixArg(['--run-prefix', 'atlas/runs/1/2'], '--run-prefix')).toThrow();
    expect(() => parseRunPrefixArg(['--run-prefix', '--write'], '--run-prefix')).toThrow();
  });
});

describe('staged agencies', () => {
  it('are the agencies whose route file is under the prefix', () => {
    const keys = [
      'atlas/runs/9/ttc.json', 'atlas/runs/9/ttc-stops.json',
      'atlas/runs/9/go-stops.json',
    ];
    expect([...stagedAgencySlugs(keys, 'atlas/runs/9', ['ttc', 'go', 'yrt'])]).toEqual(['ttc']);
  });

  it('no slug is another slug plus an artifact suffix, so a file name names one agency', () => {
    const slugs: string[] = JSON.parse(readFileSync(resolve(__dirname, '../../public/data/index.json'), 'utf8')).agencies.map((a: { slug: string }) => a.slug);
    const all = new Set(slugs);
    const clashes = slugs.flatMap(slug => AGENCY_ARTIFACT_SUFFIXES.filter(suffix => suffix && all.has(`${slug}${suffix}`)).map(suffix => `${slug}${suffix}`));
    expect(clashes).toEqual([]);
  });
});

describe('promote', () => {
  /** Made at hour 1. */
  const MARK = JSON.stringify({ files: 2, madeAt: '2026-12-27T01:00:00.000Z' });
  /** `hours`: when a file was written; 1 for one not named. */
  const store = (files: Record<string, string>, hours: Record<string, number> = {}) => {
    const puts: Record<string, string> = {};
    const listed = (keep: (key: string) => boolean) => Object.keys(files).filter(keep).map(key => ({ key, lastModified: new Date(Date.UTC(2026, 11, 27, hours[key] ?? 1)) }));
    return {
      puts,
      list: async (prefix: string) => listed(key => key.startsWith(prefix)),
      listTopLevel: async () => listed(key => /^atlas\/[^/]+$/.test(key)),
      get: async (key: string) => files[key] ?? null,
      put: async (key: string, body: string) => { puts[key] = body; },
    };
  };
  const runAll = async (tasks: Array<() => Promise<void>>) => { for (const task of tasks) await task(); };

  it('copies exactly the staged files to their top-level keys and nothing else', async () => {
    const s = store({
      'atlas/runs/9/ttc.json': 'T', 'atlas/runs/9/ttc-stops.json': 'S', 'atlas/runs/9/complete': MARK,
      'atlas/runs/9/nested/x.json': 'N',
      'atlas/runs/8/ttc.json': 'old run',
      'atlas/ttc.json': 'published',
    });
    const result = await promoteRunArtifacts('atlas/runs/9', s, runAll);
    expect(s.puts).toEqual({ 'atlas/ttc.json': 'T', 'atlas/ttc-stops.json': 'S' });
    expect(result).toEqual({ promoted: 2, skipped: ['atlas/runs/9/nested/x.json'], newer: [] });
  });

  it('leaves a refreshed file whose rebuild was made before it but went up after it (CIV-7610)', async () => {
    const s = store({ 'atlas/runs/9/complete': MARK, 'atlas/runs/9/ttc.json': 'T', 'atlas/ttc.json': 'refreshed since' }, { 'atlas/ttc.json': 4, 'atlas/runs/9/ttc.json': 30, 'atlas/runs/9/complete': 30 });
    expect(await promoteRunArtifacts('atlas/runs/9', s, runAll)).toEqual({ promoted: 0, skipped: [], newer: ['atlas/ttc.json'] });
  });

  it('replaces an older top-level file, and leaves one a refresh wrote after the rebuild (CIV-7610)', async () => {
    const s = store(
      { 'atlas/runs/9/complete': MARK, 'atlas/runs/9/ttc.json': 'T', 'atlas/runs/9/go.json': 'G', 'atlas/ttc.json': 'refreshed since', 'atlas/go.json': 'last release' },
      { 'atlas/runs/9/ttc.json': 5, 'atlas/runs/9/go.json': 5, 'atlas/ttc.json': 9, 'atlas/go.json': 0 },
    );
    expect(await promoteRunArtifacts('atlas/runs/9', s, runAll)).toEqual({ promoted: 1, skipped: [], newer: ['atlas/ttc.json'] });
    expect(s.puts).toEqual({ 'atlas/go.json': 'G' });
  });

  it('finishes a copy that broke off halfway: the files already copied stay, the rest go (CIV-7610)', async () => {
    const files: Record<string, string> = { 'atlas/runs/9/complete': MARK, 'atlas/runs/9/go.json': 'G', 'atlas/runs/9/ttc.json': 'T', 'atlas/go.json': 'old', 'atlas/ttc.json': 'old' };
    const hours: Record<string, number> = { 'atlas/runs/9/go.json': 5, 'atlas/runs/9/ttc.json': 5 };
    const first = store(files, hours);
    first.put = async (key, body) => { if (key === 'atlas/ttc.json') throw new Error('R2 down'); files[key] = body; hours[key] = 6; };
    await expect(promoteRunArtifacts('atlas/runs/9', first, runAll)).rejects.toThrow('R2 down');
    const second = store(files, hours);
    expect(await promoteRunArtifacts('atlas/runs/9', second, runAll)).toEqual({ promoted: 1, skipped: [], newer: ['atlas/go.json'] });
    expect(second.puts).toEqual({ 'atlas/ttc.json': 'T' });
    expect(files['atlas/go.json']).toBe('G');
  });

  it('maps a staged key to top-level only from inside its own prefix', () => {
    expect(promotedKey('atlas/runs/9/ttc-sections.json', 'atlas/runs/9')).toBe('atlas/ttc-sections.json');
    expect(promotedKey('atlas/runs/90/ttc.json', 'atlas/runs/9')).toBeNull();
    expect(promotedKey('atlas/runs/9/readme.txt', 'atlas/runs/9')).toBeNull();
  });

  it('copies nothing when some of the files never went up (CIV-7610)', async () => {
    const s = store({ 'atlas/runs/9/ttc.json': 'T', 'atlas/ttc.json': 'old' });
    await expect(promoteRunArtifacts('atlas/runs/9', s, runAll)).rejects.toThrow('never all went up');
    expect(s.puts).toEqual({});
  });

  it('fails when a staged file disappears, rather than skipping it', async () => {
    const s = store({ 'atlas/runs/9/ttc.json': 'T', 'atlas/runs/9/complete': MARK });
    const get = s.get;
    s.get = async key => (key.endsWith('/ttc.json') ? null : get(key));
    await expect(promoteRunArtifacts('atlas/runs/9', s, runAll)).rejects.toThrow(/vanished/);
  });
});

describe('the rebuild writes stay off top-level until the release is public', () => {
  const read = (file: string) => readFileSync(resolve(__dirname, '..', '..', file), 'utf8');

  it('reprocess stages every agency file under the run prefix when one is given', () => {
    const src = read('pipeline/reprocess-derived-artifacts.ts');
    expect(src).toContain("putStoredJson(`${runPrefix ?? 'atlas'}/${name}`");
    expect(AGENCY_ARTIFACT_SUFFIXES).toEqual(['', '-stops', '-corridors', '-trips', '-stops-meta', '-sections', '-stop-edges', '-timetable', '-stretches']);
  });

  it('the publish job stages, builds from the stage, and promotes only after publishing', () => {
    const yml = read('.github/workflows/rebuild-release.yml');
    const stage = yml.indexOf('--write --hold-uploads --run-prefix "$RUN_PREFIX"');
    const build = yml.indexOf('--allow-stale-data --source-prefix "$RUN_PREFIX" --held-files');
    const send = yml.indexOf('pipeline/stage-run-artifacts.ts --run-prefix "$RUN_PREFIX" ||');
    const publish = yml.indexOf('npm run publish-data-release');
    const promote = yml.indexOf('promote-run-artifacts.ts --run-prefix "$RUN_PREFIX"');
    expect(stage).toBeGreaterThan(0);
    expect(build).toBeGreaterThan(stage);
    // CIV-7610: held on the machine until the release is up.
    expect(send).toBeGreaterThan(yml.indexOf('releaseMcpFiles.ts --upload-built'));
    expect(publish).toBeGreaterThan(send);
    expect(send).toBeGreaterThan(build);
    expect(promote).toBeGreaterThan(publish);
    // No other top-level agency write in the publish job.
    expect(yml).not.toMatch(/reprocess-sharded\.sh --write (?!--hold-uploads --run-prefix)/);
  });
});

describe('timetable uploads (CIV-3205, CIV-5095)', () => {
  // CIV-5095 (#1568): a timetable uploaded once went stale, so every run uploads it unless ATLAS_TIMETABLE_UPLOAD=0.
  it('uploads the timetable file by default, and leaves it out only with ATLAS_TIMETABLE_UPLOAD=0', () => {
    expect(uploadedArtifactSuffixes({})).toEqual([...AGENCY_ARTIFACT_SUFFIXES]);
    expect(uploadedArtifactSuffixes({ ATLAS_TIMETABLE_UPLOAD: '' })).toEqual([...AGENCY_ARTIFACT_SUFFIXES]);
    expect(uploadedArtifactSuffixes({ ATLAS_TIMETABLE_UPLOAD: '1' })).toEqual([...AGENCY_ARTIFACT_SUFFIXES]);
    expect(uploadedArtifactSuffixes({ ATLAS_TIMETABLE_UPLOAD: '0' })).not.toContain('-timetable');
  });
  it('the publish rebuild sends the timetables unless the run sets them off', () => {
    const yml = readFileSync(resolve(__dirname, '../../.github/workflows/rebuild-release.yml'), 'utf8');
    expect(yml).toMatch(/timetables:\n(?:.*\n){2}\s+default: true/);
    expect(yml).toContain("ATLAS_TIMETABLE_UPLOAD: ${{ inputs.timetables == false && '0' || '1' }}");
  });
});

describe('one upload list for an agency (CIV-5043)', () => {
  const files = Object.fromEntries(AGENCY_ARTIFACT_SUFFIXES.map(suffix => [suffix, `body${suffix}`])) as Parameters<typeof agencyUploadList>[1];
  it('lists the files process-gtfs and refreshAgency each listed, in the same order, main GeoJSON first', () => {
    expect(agencyUploadList('ttc', files, { ATLAS_TIMETABLE_UPLOAD: '0' })).toEqual([
      ['atlas/ttc.json', 'body'], ['atlas/ttc-stops.json', 'body-stops'], ['atlas/ttc-corridors.json', 'body-corridors'],
      ['atlas/ttc-trips.json', 'body-trips'], ['atlas/ttc-stops-meta.json', 'body-stops-meta'], ['atlas/ttc-sections.json', 'body-sections'],
      ['atlas/ttc-stop-edges.json', 'body-stop-edges'], ['atlas/ttc-stretches.json', 'body-stretches'],
    ]);
  });
  it('adds the timetable unless ATLAS_TIMETABLE_UPLOAD=0, and no Live polling sidecar (CIV-5747: nothing read it)', () => {
    const list = agencyUploadList('ttc', files, {});
    expect(list.slice(-2)).toEqual([['atlas/ttc-timetable.json', 'body-timetable'], ['atlas/ttc-stretches.json', 'body-stretches']]);
    expect(list.some(([key]) => key.includes('live-polling'))).toBe(false);
  });
  // CIV-5599: restore-active-feeds hand-listed these nine keys before it used the shared list.
  it('is the set of keys restore-active-feeds wrote by hand', () => {
    expect(agencyUploadList('ttc', files, {}).map(([key]) => key).sort()).toEqual([
      'atlas/ttc.json', 'atlas/ttc-stops.json', 'atlas/ttc-corridors.json', 'atlas/ttc-trips.json', 'atlas/ttc-stops-meta.json',
      'atlas/ttc-sections.json', 'atlas/ttc-stop-edges.json', 'atlas/ttc-stretches.json', 'atlas/ttc-timetable.json',
    ].sort());
    const source = readFileSync(resolve(__dirname, '../restore-active-feeds.ts'), 'utf8');
    expect(source).toContain('agencyUploadList(');
    expect(source).not.toMatch(/r2Put\(`atlas\/\$\{agency\.slug\}/);
  });
  // CIV-5337: old against new. The hand list restore-active-feeds had before CIV-5599 (copied from 107ebe5c4^), against
  // the file map restore passes today (read from its source), must give every key the same file, timetable on and off.
  it('gives every uploaded key the same file as the old hand-written restore list', () => {
    const result = {
      geojson: 'G', stopsJson: 'S', corridorsGeojson: 'C', tripsJson: 'T', stopsMetaJson: 'SM', sectionsJson: 'SE',
      stopEdgesJson: 'SED', stretchesJson: 'STR', timetableJson: 'TT',
    };
    const oldUploads = (slug: string, env: Record<string, string | undefined>) => {
      const puts: Array<[string, string]> = [];
      const r2Put = (key: string, body: string) => { puts.push([key, body]); };
      const agency = { slug };
      // Verbatim body of the old Promise.all list (timetableUploadOn takes env here; it read process.env before).
      [
        r2Put(`atlas/${agency.slug}.json`, result.geojson),
        r2Put(`atlas/${agency.slug}-stops.json`, result.stopsJson),
        r2Put(`atlas/${agency.slug}-corridors.json`, result.corridorsGeojson),
        r2Put(`atlas/${agency.slug}-trips.json`, result.tripsJson),
        r2Put(`atlas/${agency.slug}-stops-meta.json`, result.stopsMetaJson),
        r2Put(`atlas/${agency.slug}-sections.json`, result.sectionsJson),
        r2Put(`atlas/${agency.slug}-stop-edges.json`, result.stopEdgesJson),
        r2Put(agencyStretchesKey(agency.slug), result.stretchesJson),
        ...(timetableUploadOn(env) ? [r2Put(`atlas/${agency.slug}-timetable.json`, result.timetableJson)] : []),
      ];
      return Object.fromEntries(puts);
    };
    const source = readFileSync(resolve(__dirname, '../restore-active-feeds.ts'), 'utf8');
    const literal = source.match(/agencyUploadList\(agency\.slug, (\{[\s\S]*?\})\)/)?.[1];
    expect(literal).toBeTruthy();
    const restoreFiles = new Function('result', 'STRETCHES_SUFFIX', `return (${literal});`)(result, STRETCHES_SUFFIX);
    for (const env of [{}, { ATLAS_TIMETABLE_UPLOAD: '1' }, { ATLAS_TIMETABLE_UPLOAD: '0' }]) {
      for (const slug of ['ttc', 'go-transit']) {
        const list = agencyUploadList(slug, restoreFiles, env);
        expect(list.length).toBe(new Set(list.map(([key]) => key)).size);
        expect(Object.fromEntries(list)).toEqual(oldUploads(slug, env));
      }
    }
  });
});
