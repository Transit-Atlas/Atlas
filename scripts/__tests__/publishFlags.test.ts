import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPublishFlags, PUBLISH_FLAGS, publishFlagsToSet } from '../../pipeline/publishFlags';

describe('publish flags for Mac builds (#1708)', () => {
  const allOn = Object.fromEntries(PUBLISH_FLAGS.map(f => [f, '1']));

  it('turns on every switch the repo variables set to 1, as the publish job does', () => {
    const env: Record<string, string | undefined> = {};
    expect(applyPublishFlags(env, () => ({ ...allOn, ATLAS_PIECE_READING: '0', STUDIO_LIVE_DAILY: '1' })))
      .toEqual(['ATLAS_HEADLINE_FROM_TRUNK', 'ATLAS_BRANCH_READINGS', 'ATLAS_PIECES_BY_TRIPS']);
    expect(env).toEqual({ ATLAS_HEADLINE_FROM_TRUNK: '1', ATLAS_BRANCH_READINGS: '1', ATLAS_PIECES_BY_TRIPS: '1' });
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
