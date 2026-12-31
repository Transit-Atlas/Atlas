// CIV-8045: tests left tens of thousands of folders in the Mac's temp folder. Each run now has its own, deleted at the end.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import setup, { RUN_TEMP_PREFIX } from '../../src/test/runTempFolder';

it("runs every test, and what it starts, in the run's own temp folder", () => {
  expect(basename(tmpdir())).toMatch(new RegExp(`^${RUN_TEMP_PREFIX}`));
  const child = execFileSync(process.execPath, ['-p', 'require("node:os").tmpdir()'], { encoding: 'utf8' }).trim();
  expect(child).toBe(tmpdir());
});

it('deletes what a test left, and puts the temp folder setting back', () => {
  const before = process.env.TMPDIR, end = setup();
  try {
    const left = mkdtempSync(join(tmpdir(), 'left-'));
    writeFileSync(join(left, 'file'), 'x');
    const run = dirname(left);
    expect(run).not.toBe(before);
    end();
    expect(existsSync(run)).toBe(false);
    expect(process.env.TMPDIR).toBe(before);
  } finally { process.env.TMPDIR = before; }
});
