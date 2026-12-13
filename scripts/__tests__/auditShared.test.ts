import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from '../audit/auditShared.js';

// CIV-4273 (CIV-3534): the audit scripts' copied helpers now live in scripts/audit/auditShared.ts. These pin the shared
// versions to the copies they replaced.

// audit-agency-identity.ts's copy (audit-current-gtfs.ts's is the shared one, word for word).
async function oldMapWithConcurrency<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    for (let index = next++; index < items.length; index = next++) results[index] = await fn(items[index]);
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

describe('audit shared helpers (CIV-4273)', () => {
  it('mapWithConcurrency keeps item order under uneven delays, like the old copy, and never runs more than asked', async () => {
    const items = Array.from({ length: 23 }, (_, i) => i);
    const delays = items.map(i => (i * 7) % 5);
    for (const concurrency of [1, 2, 3, 8, 40]) {
      let running = 0; let peak = 0;
      const fn = async (i: number) => { running++; peak = Math.max(peak, running); await sleep(delays[i]); running--; return `v${i}`; };
      const now = await mapWithConcurrency(items, concurrency, fn);
      expect(peak).toBeLessThanOrEqual(concurrency);
      expect(now).toEqual(await oldMapWithConcurrency(items, concurrency, fn));
      expect(now).toEqual(items.map(i => `v${i}`));
    }
    expect(await mapWithConcurrency([], 4, async x => x)).toEqual(await oldMapWithConcurrency([], 4, async x => x));
  });
});
