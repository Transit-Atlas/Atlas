/** CIV-8045: gives each test run one temp folder of its own and deletes it at the end, so no test leaves files on the Mac. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const RUN_TEMP_PREFIX = 'atlas-tests-';

export default function setup() {
  const before = process.env.TMPDIR;
  const dir = process.env.TMPDIR = mkdtempSync(join(tmpdir(), RUN_TEMP_PREFIX));
  return () => {
    if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  };
}
