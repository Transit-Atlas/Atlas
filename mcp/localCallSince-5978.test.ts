// CIV-5978: the local call log's totals over the tools chart's day window (`since`, an ISO time).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localCallGroups } from './localCallLog';

describe('localCallGroups since (CIV-5978)', () => {
  it('keeps only the calls from `since` on', () => {
    const dir = mkdtempSync(join(tmpdir(), 'calls-5978-'));
    const line = (at: string) => JSON.stringify({ at, client: 'c', clientVersion: null, tool: 'route_now', args: {}, questionId: null, ok: true, error: null, ms: 10, serverVersion: '1' });
    writeFileSync(join(dir, '2026-12.jsonl'), [line('2026-12-01T12:00:00.000Z'), line('2026-12-10T12:00:00.000Z')].join('\n'));
    const total = (since?: string) => localCallGroups(dir, since ?? null)?.reduce((n, g) => n + g.calls, 0);
    expect(total()).toBe(2);
    expect(total('2026-12-02T05:00:00.000Z')).toBe(1);
  });
});
