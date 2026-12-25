import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { expect, vi } from 'vitest';
import { SLOW_TEST_TIMEOUT_MS } from '../../src/test/slowTestTimeout';

// CIV-7390: many guard tests read all of src/, which outlasted vitest's 5 s default on a busy Mac. Every file in the
// declared set (scripts/ops/guard-tests.txt) gets the slow tests' time, so a new guard needs nothing of its own.
const root = resolve(import.meta.dirname, '../..');
const guards = readFileSync(resolve(root, 'scripts/ops/guard-tests.txt'), 'utf8').split('\n').map(line => line.replace(/#.*/, '').trim());
const file = relative(root, expect.getState().testPath ?? '').split(sep).join('/');
if (file && guards.includes(file)) vi.setConfig({ testTimeout: SLOW_TEST_TIMEOUT_MS });
