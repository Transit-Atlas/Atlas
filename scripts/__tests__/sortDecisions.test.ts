// CIV-4424: merge-ready.sh sorts the month decision logs after each union merge; the sort keeps every word.
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script
import { sortLog } from '../docs/sortDecisions.mjs';

const log = (...e: string[]) => `# Decision log\n\nIntro.\n\n${e.join('\n')}`;
describe('sortLog', () => {
  it('puts entries newest first, same-day entries in their order, and adds a missing separator', () => {
    const text = log('### 2026-12-07 — A\nRyan: "a"\n', '### 2026-12-06 — B\nRyan: "b"', '### 2026-12-07 — C\nRyan: "c"\n', '### 2026-12-05 — D\n- d\n');
    expect(sortLog(text)).toBe(log('### 2026-12-07 — A\nRyan: "a"\n', '### 2026-12-07 — C\nRyan: "c"\n', '### 2026-12-06 — B\nRyan: "b"\n', '### 2026-12-05 — D\n- d\n'));
  });
  it('leaves a sorted log untouched', () => {
    const text = log('### 2026-12-07 — A\n- a\n', '### 2026-12-06 — B\n- b\n');
    expect(sortLog(text)).toBe(text);
  });
});
