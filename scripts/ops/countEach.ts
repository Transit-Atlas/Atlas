/**
 * CIV-7308: a long count that saves each agency as it finishes, so a cloud job stopped at its time limit loses nothing.
 * In a cloud job (../_tools/run-heavy.sh --cloud) the results come back with the job, and the same command again carries on from
 * them. Nothing is returned until every item is done, so a part can't be read as the whole. Anywhere else it just counts.
 *
 *   const { countEach } = await import(`${process.cwd()}/scripts/ops/countEach.ts`);
 *   const byAgency = await countEach(slugs, async slug => ({ rows: … }), { jobs: 4 });   // then add up byAgency
 *
 * Read each item's files inside that callback. With --split, every part runs the whole script, so anything read before or outside the call is read by
 * every part. So is every file named with --feed, which the job fetches before the script starts: 659 timetables on six machines were about 4,600 reads.
 *
 * Another language, or one process for each agency: count-each.ts. What cloud-job.sh reads in $ATLAS_COUNT_DIR/<name>-<hash>/:
 * plan.txt (every item, one a line) and <item>.json.gz (a finished one's result).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

/** The exit code of a run that did its own share, or stopped early, and left items for another run. */
export const COUNT_UNFINISHED = 75;

export class CountUnfinished extends Error {}

export interface CountOptions {
  /** Tells two counts of the same items in one job apart. */
  name?: string;
  /** How many items at once. */
  jobs?: number;
}

const settings = () => {
  const share = process.env.ATLAS_COUNT_SHARE;
  const m = share ? /^(\d+)\/(\d+)$/.exec(share) : null;
  if (share && !(m && +m[1] < +m[2])) throw new Error(`ATLAS_COUNT_SHARE is <part>/<parts>, from 0, not "${share}"`);
  return { dir: process.env.ATLAS_COUNT_DIR || null, part: m ? +m[1] : 0, parts: m ? +m[2] : 1 };
};

/** Every item's result, in the order asked. An item that throws stops the count; those already done stay saved. */
export async function countItems<T>(items: readonly string[], one: (item: string) => T | Promise<T>, { name = 'count', jobs = 1 }: CountOptions = {}): Promise<Map<string, T>> {
  const odd = [name, ...items].find(i => !/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(i));
  if (odd !== undefined) throw new Error(`countEach: "${odd}" can't name a file; use a slug`);
  if (new Set(items).size !== items.length) throw new Error('countEach: an item is listed twice');
  if (!(Number.isInteger(jobs) && jobs > 0)) throw new Error(`countEach: jobs is a whole number from 1, not ${jobs}`);
  const { dir, part, parts } = settings();
  const plan = items.map(i => `${i}\n`).join('');
  const folder = dir && join(dir, `${name}-${createHash('sha256').update(plan).digest('hex').slice(0, 8)}`);
  const done = new Map<string, T>();
  if (folder) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'plan.txt'), plan);
    for (const item of items) {
      const file = join(folder, `${item}.json.gz`);
      if (existsSync(file)) done.set(item, (JSON.parse(gunzipSync(readFileSync(file)).toString()) as { result: T }).result);
    }
  }
  const mine = items.filter((item, i) => i % parts === part && !done.has(item));
  let next = 0, failed = false;
  await Promise.all(Array.from({ length: Math.min(jobs, mine.length) }, async () => {
    while (!failed && next < mine.length) {
      const item = mine[next++];
      try {
        const packed = JSON.stringify({ result: (await one(item)) ?? null });
        // Every result goes through JSON, saved or not, so a resumed count adds up exactly what an unbroken one does.
        done.set(item, (JSON.parse(packed) as { result: T }).result);
        if (!folder) continue;
        // Under its own name only once whole: a job stopped mid-write leaves no half result.
        const file = join(folder, `${item}.json.gz`), half = join(folder, `.${item}.${process.pid}`);
        writeFileSync(half, gzipSync(packed));
        renameSync(half, file);
      } catch (err) {
        failed = true;
        throw new Error(`countEach: ${item} failed: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
    }
  }));
  const left = items.filter(i => !done.has(i));
  if (left.length) throw new CountUnfinished(`${done.size} of ${items.length} done; ${left.length} belong to other parts of this count (this was part ${part + 1} of ${parts})`);
  return new Map(items.map(i => [i, done.get(i) as T]));
}

/** countItems for a script: a part that leaves items for the other parts ends the script here, before its totals. */
export async function countEach<T>(items: readonly string[], one: (item: string) => T | Promise<T>, options?: CountOptions): Promise<Map<string, T>> {
  try { return await countItems(items, one, options); } catch (err) {
    if (!(err instanceof CountUnfinished)) throw err;
    console.log(err.message);
    process.exit(COUNT_UNFINISHED);
  }
}
