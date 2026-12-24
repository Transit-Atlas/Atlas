import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

// CIV-6187: a newer push to a pull request cancels its older CI run. Runs on main and dispatched runs must never cancel each
// other, even on the same commit, so they group by run id.
it('ci.yml cancels only a pull request\'s own older runs', () => {
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8')) as { concurrency?: { group?: string; 'cancel-in-progress'?: boolean } };
  expect(ci.concurrency).toEqual({ group: 'ci-${{ github.event.pull_request.number || github.run_id }}', 'cancel-in-progress': true });
});
