import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTHING_TO_REBUILD, runUpload } from '../history-v2-upload.js';

// CIV-5048 (history-rebuild write run 48680745417): bigbluebus had published weeks but no archived zip for any of them
// ("Pinned: 0 rebuilt, 9 not pinnable, 0 failed"), so its rebuild was empty, the upload refused, and the 12 agencies
// after it never ran. An agency with nothing to rebuild is skipped and named; an empty rebuild from real zips still stops.
const ENV_ON = { ATLAS_HISTORY_V2: '1' };
const noRemote = async () => { throw new Error('R2 must not be touched'); };

function agencyDirs(zips: string[]): { rebuilt: string; zipDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'hist-5048-'));
  const rebuilt = join(root, 'rebuilt', 'full-rebuild');
  const zipDir = join(root, 'zips');
  mkdirSync(rebuilt, { recursive: true });
  mkdirSync(zipDir, { recursive: true });
  for (const z of zips) writeFileSync(join(zipDir, z), 'zip');
  return { rebuilt, zipDir };
}

describe('an agency with nothing to rebuild is skipped, not refused (CIV-5048)', () => {
  it('no zip for any week: NOTHING TO REBUILD, exit 0, R2 untouched', async () => {
    const { rebuilt, zipDir } = agencyDirs([]);
    const lines: string[] = [];
    const code = await runUpload({ log: l => lines.push(l), argv: ['--slug', 'bigbluebus', '--dir', rebuilt, '--zip-dir', zipDir, '--replace-approved', 'CIV-4374', '--write'], env: ENV_ON, makeRemote: noRemote });
    expect(code).toBe(0);
    expect(lines.join('\n')).toContain(`${NOTHING_TO_REBUILD}: bigbluebus`);
  });

  it('zips there but the rebuild wrote nothing: still refused', async () => {
    const { rebuilt, zipDir } = agencyDirs(['20200620.zip']);
    const lines: string[] = [];
    const code = await runUpload({ log: l => lines.push(l), argv: ['--slug', 'bigbluebus', '--dir', rebuilt, '--zip-dir', zipDir, '--replace-approved', 'CIV-4374', '--write'], env: ENV_ON, makeRemote: noRemote });
    expect(code).toBe(1);
    expect(lines.join('\n')).toMatch(/REFUSED: no sidecars or shapes found for bigbluebus/);
  });

  it('without --zip-dir an empty rebuild is refused as before', async () => {
    const { rebuilt } = agencyDirs([]);
    const lines: string[] = [];
    const code = await runUpload({ log: l => lines.push(l), argv: ['--slug', 'bigbluebus', '--dir', rebuilt, '--write'], env: ENV_ON, makeRemote: noRemote });
    expect(code).toBe(1);
  });

  it('both workflow jobs pass the zips folder and list the skipped agencies at the end', () => {
    const wf = readFileSync('.github/workflows/history-rebuild.yml', 'utf8');
    expect(wf.match(/history-v2-upload\.ts[^\n]*--zip-dir "\$D\/zips"/g)?.length).toBe(2);
    expect(wf.match(/NOTHING TO REBUILD/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});
