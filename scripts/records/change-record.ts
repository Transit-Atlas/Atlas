/**
 * CIV-5570: write the change record of the release that was just published, against the one it replaced. Both are still
 * in the public bucket at publish time (releases are pruned to 3). Writes nothing to R2.
 *
 *   npx tsx scripts/records/change-record.ts --out tmp/change-record.json [--to <releaseId>] [--from <releaseId>] [--from-r2]
 *
 * Reads the public address; --from-r2 reads the same files through R2 with the keys in the environment. The publish step
 * uses that, because Cloudflare answers GitHub's machines with 403 on the public address (release-mxp2f3yr got no record).
 *
 * Needs public/data/index.json (the agency list; the publish step has it). Whether an agency's feed changed is read from the
 * two releases' agency files (builtFrom.feed, CIV-5570), never from config: a file built before that stamp reads as unknown.
 */
import '../../shared/count-reads.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { publicBucketGetter, readLiveSummary } from '../../pipeline/releaseDiffBaseline.js';
import { readsWhereHeld } from '../../pipeline/releaseReadsOnDisk.js';
import { summarizeArtifact } from '../../pipeline/releaseDiffSummary.js';
import { publicCatalogSlugs } from '../../pipeline/releaseGuard.js';
import { runWithConcurrency } from '../../pipeline/utils.js';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths.js';
import { cliArg } from './cliArg.js';
import { buildChangeRecord, feedIdentity, type ReleaseRef } from './changeRecord.js';
import { agencyPrefixFor, type AgencyFilePointer } from '../../shared/agencyReuse.js';

/** The release listed just before `toId` in release-history.json (oldest first); the last one when `toId` isn't listed yet. One Atlas had gone back past wasn't the one replaced (CIV-7822). */
export function previousReleaseId(history: Array<{ releaseId?: unknown; wentBackPast?: unknown }>, toId: string): string | null {
  const ids = history.filter(h => h.wentBackPast !== true || h.releaseId === toId).map(h => h.releaseId).filter((id): id is string => typeof id === 'string');
  const at = ids.indexOf(toId);
  return (at === -1 ? ids.at(-1) : ids[at - 1]) ?? null;
}

async function main() {
  const out = cliArg('--out');
  if (!out) throw new Error('Give --out <file>.');
  const get = process.argv.includes('--from-r2')
    ? (await import('../../pipeline/r2.js')).r2Get
    : publicBucketGetter((process.env.R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, ''));
  const json = async <T>(key: string): Promise<T> => {
    const text = await get(key);
    if (text == null) throw new Error(`${key} is not in the public bucket`);
    return JSON.parse(text) as T;
  };
  const toId = cliArg('--to') ?? (await json<{ releaseId: string }>('atlas/release.json')).releaseId;
  const fromId = cliArg('--from') ?? previousReleaseId(await json<Array<{ releaseId?: unknown }>>('atlas/release-history.json'), toId);
  if (!fromId) throw new Error(`No release before ${toId} in the release history.`);
  const manifest = async (id: string): Promise<ReleaseRef & { pointer: AgencyFilePointer }> => {
    const m = await json<AgencyFilePointer & { generatedAt?: string; codeVersion?: string }>(`atlas/releases/${id}/manifest.json`);
    // CIV-6370: the pointer, so each agency is read from the release that holds it (agencyReuse).
    return { id: m.releaseId, generatedAt: m.generatedAt ?? null, codeVersion: m.codeVersion ?? null, pointer: m };
  };
  const [from, to] = [await manifest(fromId), await manifest(toId)];

  const index = JSON.parse(fs.readFileSync('public/data/index.json', 'utf8')) as { agencies?: Array<Record<string, unknown>> };
  const slugs = publicCatalogSlugs(index.agencies ?? []);
  // Each release's route file is read once: the gate's summary and the feed stamp both come from the same text.
  const read = async (pointer: AgencyFilePointer, slug: string) => {
    const prefix = agencyPrefixFor(pointer, slug);
    const seen: { text: string | null } = { text: null };
    const capture = async (key: string) => {
      const body = await get(key);
      if (key === `${prefix}/${slug}.json`) seen.text = body;
      return body;
    };
    const summary = await readLiveSummary(slug, readsWhereHeld(pointer, capture), [prefix]);
    return { summary, feed: seen.text ? feedIdentity(JSON.parse(seen.text) as { builtFrom?: unknown }) : null };
  };
  const inputs = await runWithConcurrency(slugs.map(slug => async () => {
    const [before, after] = [await read(from.pointer, slug), await read(to.pointer, slug)];
    return { slug, before: before.summary, after: after.summary, feedBefore: before.feed, feedAfter: after.feed };
  }), 8);
  const record = buildChangeRecord(
    { id: from.id, generatedAt: from.generatedAt, codeVersion: from.codeVersion },
    { id: to.id, generatedAt: to.generatedAt, codeVersion: to.codeVersion },
    new Date().toISOString(), inputs, summarizeArtifact('{"features":[]}', null),
  );
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
  const t = record.totals;
  console.log(`Change record ${from.id} -> ${to.id}: ${t.agenciesChanged} of ${t.agenciesChecked} agencies changed (${t.scheduleChanges} schedule, ${t.atlasFixes} Atlas fix); lines +${t.added} -${t.removed} net ${t.net}, ${t.changed} changed.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
