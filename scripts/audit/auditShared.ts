// Helpers shared by the audit scripts (CIV-3534 batch 3): each was copied into two scripts. Each script keeps its own
// fetch code and User-Agent.
/** Adds one to `record[key]`, starting from 0. */
export const increment = (record: Record<string, number>, key: string): void => { record[key] = (record[key] ?? 0) + 1; };

/** A tier's order for comparing: its minutes as a number, "span" last (infinite). */
export const tierRank = (tier: string): number => tier === 'span' ? Number.POSITIVE_INFINITY : Number(tier);

/** fn over items with at most `concurrency` running at once; results keep the items' order. */
export async function mapWithConcurrency<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}
