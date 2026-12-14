/**
 * CIV-5570: write the change record of the release that was just published, against the one it replaced. Both are still
 * in the public bucket at publish time (releases are pruned to 3), read over HTTPS only. Writes nothing to R2.
 *
 *   npx tsx scripts/records/change-record.ts --out tmp/change-record.json [--to <releaseId>] [--from <releaseId>]
 *
 * Needs public/data/index.json (the agency list; the publish step has it) and git history for the feed fields: an
 * agency's feed counts as changed when its config/agencies file (lastFeedContentKey, lastFeedVersion) differs from the
 * one at the commit the release was built from, the same "before the refresh rewrote the configs" read publish uses.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { publicBucketGetter, readLiveSummary } from '../../pipeline/releaseDiffBaseline.js';
import { summarizeArtifact } from '../../pipeline/releaseDiffSummary.js';
import { publicCatalogSlugs } from '../../pipeline/releaseGuard.js';
import { runWithConcurrency } from '../../pipeline/utils.js';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths.js';
import { cliArg } from './cliArg.js';
import { buildChangeRecord, type ReleaseRef } from './changeRecord.js';

/** The release listed just before `toId` in release-history.json (oldest first); the last one when `toId` isn't listed yet. */
export function previousReleaseId(history: Array<{ releaseId?: unknown }>, toId: string): string | null {
  const ids = history.map(h => h.releaseId).filter((id): id is string => typeof id === 'string');
  const at = ids.indexOf(toId);
  return (at === -1 ? ids.at(-1) : ids[at - 1]) ?? null;
}

/** The feed fields that say a new schedule arrived, from an agency config's JSON text; null when it has neither. */
export function feedFingerprint(configJson: string | null): string | null {
  if (!configJson) return null;
  try {
    const config = JSON.parse(configJson) as { lastFeedContentKey?: unknown; lastFeedVersion?: unknown };
    const key = typeof config.lastFeedContentKey === 'string' ? config.lastFeedContentKey : '';
    const version = typeof config.lastFeedVersion === 'string' ? config.lastFeedVersion : '';
    return key || version ? `${key}|${version}` : null;
  } catch {
    return null;
  }
}

async function main() {
  const out = cliArg('--out');
  if (!out) throw new Error('Give --out <file>.');
  const base = (process.env.R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '');
  const get = publicBucketGetter(base);
  const json = async <T>(key: string): Promise<T> => {
    const text = await get(key);
    if (text == null) throw new Error(`${key} is not in the public bucket`);
    return JSON.parse(text) as T;
  };
  const toId = cliArg('--to') ?? (await json<{ releaseId: string }>('atlas/release.json')).releaseId;
  const fromId = cliArg('--from') ?? previousReleaseId(await json<Array<{ releaseId?: unknown }>>('atlas/release-history.json'), toId);
  if (!fromId) throw new Error(`No release before ${toId} in the release history.`);
  const manifest = async (id: string): Promise<ReleaseRef & { agencyPrefix: string }> => {
    const m = await json<{ releaseId: string; generatedAt?: string; codeVersion?: string; agencyPrefix: string }>(`atlas/releases/${id}/manifest.json`);
    return { id: m.releaseId, generatedAt: m.generatedAt ?? null, codeVersion: m.codeVersion ?? null, agencyPrefix: m.agencyPrefix.replace(/\/$/, '') };
  };
  const [from, to] = [await manifest(fromId), await manifest(toId)];

  const index = JSON.parse(fs.readFileSync('public/data/index.json', 'utf8')) as { agencies?: Array<Record<string, unknown>> };
  const slugs = publicCatalogSlugs(index.agencies ?? []);
  const configBefore = (slug: string): string | null => {
    if (!to.codeVersion) return null;
    try {
      return execFileSync('git', ['show', `${to.codeVersion}:config/agencies/${slug}.json`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  };
  const configAfter = (slug: string): string | null => {
    try { return fs.readFileSync(`config/agencies/${slug}.json`, 'utf8'); } catch { return null; }
  };
  const inputs = await runWithConcurrency(slugs.map(slug => async () => ({
    slug,
    before: await readLiveSummary(slug, get, [from.agencyPrefix]),
    after: await readLiveSummary(slug, get, [to.agencyPrefix]),
    feedBefore: feedFingerprint(configBefore(slug)),
    feedAfter: feedFingerprint(configAfter(slug)),
  })), 8);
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
