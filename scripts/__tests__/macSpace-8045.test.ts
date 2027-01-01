// CIV-8045: the line in `npm run flags` that says when the Mac needs its old test files zipped.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { macSpaceLine, oldTestFiles, spaceLine } from '../ops/macSpace';

const GB = 1e9, NOW = Date.UTC(2027, 0, 31), BIG = 200_000;
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'mac-space-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });
const put = (path: string, days: number, size = BIG) => {
  const file = join(root, path), at = new Date(NOW - days * 86_400_000);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'x'.repeat(size));
  utimesSync(file, at, at);
};

it('says nothing with room on the disk and few old files', () => {
  expect(spaceLine(150 * GB, { bytes: 20 * GB, whole: true })).toBeNull();
});

it('speaks up under 150 GB free, or over 20 GB of old test files, in one line', () => {
  const low = spaceLine(149 * GB, { bytes: 3 * GB, whole: true }), many = spaceLine(230 * GB, { bytes: 21 * GB, whole: false });
  expect(low).toContain('149 GB free, 3 GB of test files unchanged for 30 days');
  expect(many).toContain('230 GB free, at least 21 GB of test files');
  for (const line of [low, many]) expect(line!.split('\n')).toHaveLength(1);
});

it('counts only the large, unzipped files nobody has changed for 30 days, in the test folders', async () => {
  put('_reports/a/deep/old.json', 31);
  put('_dry-runs/1/old.json', 40);
  put('_keep/handoff/dryrun-files/2/old.pmtiles', 40);
  for (const [path, days, size] of [['_reports/a/new.json', 29], ['_reports/a/small.json', 40, 99_999], ['_reports/a/old.zip', 40], ['_dry-runs/1/old.json.gz', 40], ['_keep/notes/old.json', 40]] as const) put(path, days, size);
  put('_dry-runs/3/old.json', 40);
  put('_dry-runs/3/.keep', 40, 1);
  expect(await oldTestFiles(root, NOW)).toEqual({ bytes: 3 * BIG, whole: true });
});

it('stops when its time is up, and says so', async () => {
  put('_reports/a/old.json', 31);
  expect(await oldTestFiles(root, NOW, -1)).toEqual({ bytes: 0, whole: false });
});

it('says nothing where the test folders are not, as on GitHub', async () => {
  expect(await macSpaceLine(join(root, 'none'))).toBeNull();
});
