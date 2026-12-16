import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPublishFlags, assertPublishFlagsSet, PUBLISH_FLAGS, publishFlagsToSet } from '../../pipeline/publishFlags';

describe('publish flags for Mac builds (#1708)', () => {
  const allOn = Object.fromEntries(PUBLISH_FLAGS.map(f => [f, '1']));

  it('turns on every switch the repo variables set to 1, as the publish job does', () => {
    const env: Record<string, string | undefined> = {};
    expect(applyPublishFlags(env, () => ({ ...allOn, ATLAS_PIECE_READING: '0', STUDIO_LIVE_DAILY: '1' })))
      .toEqual(['ATLAS_HEADLINE_FROM_TRUNK', 'ATLAS_BRANCH_READINGS', 'ATLAS_PIECES_BY_TRIPS']);
    expect(env).toEqual({ ATLAS_HEADLINE_FROM_TRUNK: '1', ATLAS_PIECE_READING: '0', ATLAS_BRANCH_READINGS: '1', ATLAS_PIECES_BY_TRIPS: '1' });
  });

  it('leaves a switch the shell set, and all of them with ATLAS_PUBLISH_FLAGS=none', () => {
    expect(publishFlagsToSet(allOn, { ATLAS_PIECE_READING: '0' })).not.toContain('ATLAS_PIECE_READING');
    const env = { ATLAS_PUBLISH_FLAGS: 'none' };
    expect(applyPublishFlags(env, () => { throw new Error('not read'); })).toEqual([]);
    expect(env).toEqual({ ATLAS_PUBLISH_FLAGS: 'none' });
  });

  it('stops rather than building with every switch off when the variables cannot be read', () => {
    expect(() => applyPublishFlags({}, () => { throw new Error('gh: not logged in'); })).toThrow(/ATLAS_PUBLISH_FLAGS=none/);
  });

  it('#1874: every workflow step that runs a flag-reading script sets the switches itself, never reading them with gh', () => {
    // The scripts that call applyPublishFlags, and studio-builds, which runs compare-feed-dates as a child process.
    const flagScripts = ['scripts/audit/compare-feed-dates.ts', 'scripts/studio/studio-builds.ts'];
    const steps = readFileSync('.github/workflows/rebuild-release.yml', 'utf8').split(/\n(?=      - name: )/);
    const using = steps.filter(step => flagScripts.some(s => step.includes(s)));
    expect(using.length).toBe(2);
    for (const step of using) {
      const name = /- name: (.+)/.exec(step)?.[1];
      expect(step, name).toMatch(/\n\s+ATLAS_PUBLISH_FLAGS: none\n/);
      // The publish step takes each switch from the repo variables, as the publish job does; the dry run's are already in its job env.
      if (!name?.includes('(dry run)')) {
        for (const flag of PUBLISH_FLAGS) expect(step, `${name}: ${flag}`).toContain(`${flag}: \${{ vars.${flag} }}`);
      }
    }
  });

  it('CIV-3793: in a workflow step, leaves the switches the job env set and never reads them with gh', () => {
    const env = { GITHUB_ACTIONS: 'true', ATLAS_PIECE_READING: '1' };
    expect(applyPublishFlags(env, () => { throw new Error('not read'); })).toEqual([]);
    expect(env).toEqual({ GITHUB_ACTIONS: 'true', ATLAS_PIECE_READING: '1' });
  });

  it('CIV-3793: local process and reprocess runs build with the publish switches', () => {
    for (const file of ['pipeline/process-gtfs.ts', 'pipeline/reprocess-derived-artifacts.ts']) {
      expect(readFileSync(file, 'utf8'), file).toMatch(/\n\s+applyPublishFlags\(\);/);
    }
  });

  it('names the same switches as the rebuild workflow', () => {
    const yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    const allowed = /allowed=" ([A-Z_ ]+) "/.exec(yml)?.[1].split(' ');
    expect(allowed).toEqual([...PUBLISH_FLAGS]);
  });
});

describe('no build reads routes without being told how (CIV-6037)', () => {
  const all = (v: string) => Object.fromEntries(PUBLISH_FLAGS.map(f => [f, v]));

  it('accepts four switches set to 1 or 0, or ATLAS_PUBLISH_FLAGS=none', () => {
    for (const env of [all('1'), all('0'), { ATLAS_PUBLISH_FLAGS: 'none' }]) expect(() => assertPublishFlagsSet(env)).not.toThrow();
  });

  it('stops on a missing switch, or an empty one (an unset repo variable)', () => {
    expect(() => assertPublishFlagsSet({})).toThrow(/Not set to 1 or 0: ATLAS_HEADLINE_FROM_TRUNK/);
    expect(() => assertPublishFlagsSet({ ...all('1'), ATLAS_PIECES_BY_TRIPS: '' })).toThrow('Not set to 1 or 0: ATLAS_PIECES_BY_TRIPS.');
  });

  /** Every repo file a script loads, by its relative imports (dynamic ones too). */
  function loads(entry: string, seen = new Set<string>()): Set<string> {
    if (seen.has(entry) || !existsSync(entry)) return seen;
    seen.add(entry);
    const src = readFileSync(entry, 'utf8');
    for (const m of src.matchAll(/(?:from\s+|import\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const base = join(dirname(entry), m[1]);
      const file = [base, base.replace(/\.js$/, '.ts'), base.replace(/\.mjs$/, '.mts'), `${base}.ts`, join(base, 'index.ts')].find(f => /\.[mc]?[jt]s$/.test(f) && existsSync(f));
      if (file) loads(file, seen);
    }
    return seen;
  }

  it('every workflow that runs processAgencyFeeds names all four switches', () => {
    const npm = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts;
    const scriptsIn = (text: string) => [...text.matchAll(/\b((?:pipeline|scripts)\/[\w./-]+\.m?ts)\b/g)].map(m => m[1]);
    const reads: string[] = [];
    for (const name of readdirSync('.github/workflows').filter(f => f.endsWith('.yml'))) {
      const yml = readFileSync(join('.github/workflows', name), 'utf8').split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
      const run = [...scriptsIn(yml.replace(/vitest[^\n]*/g, '')), ...[...yml.matchAll(/npm run (?:-s )?([\w:-]+)/g)].flatMap(m => scriptsIn(npm[m[1]] ?? ''))];
      if (!run.some(s => /processAgencyFeeds/.test([...loads(s)].filter(f => f !== 'pipeline/agencyFeeds.ts').map(f => readFileSync(f, 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')).join('\n')))) continue;
      reads.push(name);
      for (const flag of PUBLISH_FLAGS) expect(yml, `${name}: ${flag}`).toContain(`\${{ vars.${flag} }}`);
    }
    expect(reads).toEqual(expect.arrayContaining(['history-rebuild.yml', 'history-backfill.yml', 'history-supersede.yml', 'history-v1-grade-reread.yml', 'history-notrip-sidecars.yml', 'refresh-feeds.yml', 'rebuild-release.yml']));
  });

  it('a History file is marked as read by the main stretch only when it was', () => {
    expect(readFileSync('pipeline/backfill-history-v2.ts', 'utf8')).toMatch(/applyPublishFlags\(\);\n\s+if \(!headlineFromTrunkFromEnv\(\)\) throw/);
    for (const f of ['pipeline/history-v1-grade-reread.ts', 'pipeline/history-v2-notrip-backfill.ts']) expect(readFileSync(f, 'utf8'), f).toContain('applyPublishFlags();\n  assertPublishFlagsSet();');
  });

  it('a release can leave the public History file alone (skip_history), off unless asked', () => {
    const yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    expect(yml).toMatch(/- name: Rebuild history config\n\s+if: [^\n]*&& !inputs\.skip_history\n/);
    expect(yml).toMatch(/\n {6}skip_history:\n[^\n]+\n\s+required: false\n\s+default: false\n\s+type: boolean\n/);
  });
});
