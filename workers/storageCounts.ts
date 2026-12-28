/**
 * CIV-7876 (Ryan, 2026-12-28, picked 1): each Worker keeps a count of its own storage reads, listings and writes, because Cloudflare's
 * figures never say which program asked. A run that used storage saves a record in Cloudflare's Analytics Engine, and the daily storage
 * check adds them up (scripts/ops/workerStorage.ts). Runs at the same moment share the numbers, so one record can hold more than one
 * run's; the totals are right all the same. It holds the Worker's name and numbers: no file, visitor or address.
 */
export const STORAGE_COUNTS_DATASET = 'atlas_storage_counts';
/** The storage each binding reads, as the wrangler files name it (storageCounts-7876.test.ts compares them). */
export const BUCKET_OF: Readonly<Record<string, string>> = {
  ATLAS_DATA: 'atlas', LIVE_ARCHIVE: 'atlas-live', MCP_LIVE_ARCHIVE: 'atlas-live', BUCKET: 'atlas-live', MCP_LIVE: 'atlas-mcp-live', STUDIO_BUCKET: 'atlas-mcp-live',
};
/** What a record's numbers are, in order: reads of each bucket, then listings and writes of any. */
export const COUNTED = ['atlas', 'atlas-live', 'atlas-mcp-live', 'list', 'write'] as const;
type Counted = (typeof COUNTED)[number];

/** Optional: a Worker without it (a test copy, a local run) counts nothing. */
export interface StorageCountsEnv { STORAGE_COUNTS?: { writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void } }

/** The paid calls, by what Cloudflare bills them as. A read of a missing file is billed too; a delete is free. */
const PAID = new Map<PropertyKey, 'read' | 'list' | 'write'>([['get', 'read'], ['head', 'read'], ['list', 'list'], ['put', 'write'], ['createMultipartUpload', 'write']]);
const counts = new Map<Counted, number>();
/** One counted bucket for each real one, so code that keeps a cache for as long as its bucket is the same one still does. */
const counted = new WeakMap<object, object>();

function countedBucket(bucket: object, name: string): object {
  let own = counted.get(bucket);
  if (!own) {
    own = new Proxy(bucket, {
      get(target, prop) {
        const value: unknown = Reflect.get(target, prop, target);
        if (typeof value !== 'function') return value;
        const paid = PAID.get(prop), as = (paid === 'read' ? name : paid) as Counted | undefined;
        return (...args: unknown[]): unknown => {
          if (as) counts.set(as, (counts.get(as) ?? 0) + 1);
          return Reflect.apply(value, target, args);
        };
      },
    });
    counted.set(bucket, own);
  }
  return own;
}

/** Runs `run` with buckets that count, then saves the numbers. A read made after the answer went out is saved with the next run's. */
export async function withStorageCounts<E extends StorageCountsEnv, T>(env: E, worker: string, run: (env: E) => Promise<T>): Promise<T> {
  const store = env.STORAGE_COUNTS;
  if (!store) return run(env);
  const own = { ...env } as E & Record<string, unknown>;
  for (const [binding, name] of Object.entries(BUCKET_OF)) if (own[binding]) Object.assign(own, { [binding]: countedBucket(own[binding] as object, name) });
  try { return await run(own); } finally {
    if (counts.size) {
      const doubles = COUNTED.map(c => counts.get(c) ?? 0);
      counts.clear();
      // The count never costs anyone their answer.
      try { store.writeDataPoint({ indexes: [worker], blobs: [worker], doubles }); } catch (e) { console.error(`storage counts not saved: ${e instanceof Error ? e.message : e}`); }
    }
  }
}
