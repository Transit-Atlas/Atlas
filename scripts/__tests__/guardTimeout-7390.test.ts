import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SLOW_TEST_TIMEOUT_MS } from '../../src/test/slowTestTimeout';

// CIV-7390: curlyApostrophes, mcpProductName and productNames timed out at vitest's 5 s default on a busy Mac.
describe('guard tests get the slow tests’ time (CIV-7390)', () => {
  it('a file in the guard set, as this one is, runs with it', ({ task }) => {
    expect(task.timeout).toBe(SLOW_TEST_TIMEOUT_MS);
  });

  it('the source-wide guards are in that set, and both test projects they run in read it', () => {
    const list = readFileSync('scripts/ops/guard-tests.txt', 'utf8').split('\n');
    for (const name of ['curlyApostrophes', 'mcpProductName', 'productNames']) expect(list).toContain(`src/content/__tests__/${name}.test.ts`);
    expect(readFileSync('vitest.config.ts', 'utf8').match(/scripts\/ops\/guardTimeout\.ts/g)).toHaveLength(2);
  });
});
