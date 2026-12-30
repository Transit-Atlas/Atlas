import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Raw reads that may stay: files never stored compressed by compressedFiles.ts (the recorder's archives and the release pointer). */
const RAW = ['local-api/liveStore.ts', 'mcp/liveNowData.ts', 'scripts/live/liveArchiveStore.ts', 'scripts/ops/cloud-job-data.ts', 'shared/storedText.ts'];

it('every other read of a bucket as text goes through storedText.ts, which unpacks a compressed file (CIV-7760)', () => {
  const files = execFileSync('git', ['ls-files', 'pipeline', 'scripts', 'mcp', 'local-api', 'shared', 'api', 'workers'], { encoding: 'utf8' }).split('\n')
    .filter(f => /\.(ts|mjs)$/.test(f) && !/__tests__|\.test\./.test(f));
  expect(files.filter(f => readFileSync(f, 'utf8').includes('transformToString()')).sort()).toEqual(RAW);
  // A Worker's binding read straight; liveNowData reads only the recorder's archive.
  expect(files.filter(f => /\bobj\.json\b/.test(readFileSync(f, 'utf8')))).toEqual(['mcp/liveNowData.ts']);
});
