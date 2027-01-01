/** CIV-7888: fails the run for a connection refused after its test file had ended, when no test is left to fail. */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function leftRefused(dir: string): string[] {
  return readdirSync(dir).flatMap(f => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean));
}

export default function setup() {
  const dir = process.env.ATLAS_TEST_REFUSED_DIR = mkdtempSync(join(tmpdir(), 'atlas-refused-'));
  return () => {
    const left = [...new Set(leftRefused(dir))];
    rmSync(dir, { recursive: true });
    if (left.length) throw new Error(`After its test file had ended, something tried to reach real storage: ${left.join('; ')}. See src/test/noRealStorage.ts.`);
  };
}
