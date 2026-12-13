#!/usr/bin/env npx tsx
/**
 * CIV-3952 (CIV-3948 c): the rebuild dry run tests a feed switch for real. A dry run reads each agency's zip
 * archived in R2, so a commit that changes an agency's feedUrl was never tested on its new feed (and a hidden
 * agency was skipped outright: CIV-3945, Lowell, had to be checked on the Mac).
 *
 * This compares every config/agencies/<slug>.json feedUrl in this checkout with the same file in a base
 * checkout's config folder, downloads each changed (or new) agency's feed from its new URL as <out>/zips/<slug>.zip
 * (the name reprocess-derived-artifacts reads from ATLAS_LOCAL_ARCHIVE_DIR), and writes <out>/feed-switches.json.
 *
 *   npx tsx scripts/ops/feed-switch-zips.ts --base-config tmp/feed-base/config/agencies --out tmp/feed-switch
 *
 * Prints `slugs=<space-separated slugs downloaded>` last, for $GITHUB_OUTPUT. Read-only: it writes nothing but
 * the out folder. A download that fails is listed in the summary and left out (the dry run then reads the archive).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { downloadFeedBuffer } from '../../pipeline/downloadFeed.js';
import { resolveFeedUrl } from '../../pipeline/feedUrl.js';
import { agencyShowsPublicly, type ShowsSetting } from '../../shared/agencyShows.js';

export interface FeedConfig {
  slug?: string;
  feedUrl?: string | null;
  feedApiKeyEnvVar?: string;
  feedApiKeyParam?: string;
  shows?: ShowsSetting;
}

export interface FeedSwitch {
  slug: string;
  from: string | null;
  to: string;
  hidden: boolean;
  status?: 'downloaded' | 'failed';
  bytes?: number;
  error?: string;
}

/** Agencies whose feedUrl differs from the base's (a new agency counts, with from = null). Removed URLs don't. */
export function changedFeedUrls(head: Map<string, FeedConfig>, base: Map<string, FeedConfig>): FeedSwitch[] {
  const out: FeedSwitch[] = [];
  for (const [slug, cfg] of [...head].sort(([a], [b]) => a.localeCompare(b))) {
    const to = cfg.feedUrl?.trim();
    if (!to) continue;
    const from = base.get(slug)?.feedUrl?.trim() || null;
    if (from === to) continue;
    out.push({ slug, from, to, hidden: !agencyShowsPublicly(cfg) });
  }
  return out;
}

export function readConfigDir(dir: string): Map<string, FeedConfig> {
  const configs = new Map<string, FeedConfig>();
  if (!existsSync(dir)) return configs;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const cfg = JSON.parse(readFileSync(join(dir, file), 'utf8')) as FeedConfig;
      configs.set(cfg.slug ?? file.replace(/\.json$/, ''), cfg);
    } catch {
      // Not an agency config: skipped, as the index builder would refuse it anyway.
    }
  }
  return configs;
}

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

async function main(): Promise<void> {
  const baseDir = arg('--base-config');
  const outDir = resolve(arg('--out') ?? 'tmp/feed-switch');
  if (!baseDir) throw new Error('--base-config <folder> is required');
  if (!existsSync(baseDir)) throw new Error(`No base config folder at ${baseDir}`);
  const head = readConfigDir('config/agencies');
  const switches = changedFeedUrls(head, readConfigDir(baseDir));
  mkdirSync(join(outDir, 'zips'), { recursive: true });
  for (const sw of switches) {
    const cfg = head.get(sw.slug)!;
    try {
      const url = resolveFeedUrl(sw.to, cfg.feedApiKeyEnvVar, cfg.feedApiKeyParam)!;
      const body = await downloadFeedBuffer(url);
      writeFileSync(join(outDir, 'zips', `${sw.slug}.zip`), body);
      Object.assign(sw, { status: 'downloaded', bytes: body.length });
      console.log(`${sw.slug}: downloaded ${body.length} bytes from its new feedUrl${sw.hidden ? ' (hidden agency)' : ''}`);
    } catch (e) {
      // Never print the resolved URL: it may carry an API key.
      Object.assign(sw, { status: 'failed', error: e instanceof Error ? e.message : String(e) });
      console.log(`${sw.slug}: could not download its new feed (${sw.error}); the dry run reads its archive instead`);
    }
  }
  writeFileSync(join(outDir, 'feed-switches.json'), JSON.stringify({ switches }, null, 2) + '\n');
  if (!switches.length) console.log('No agency changes its feedUrl against the base.');
  console.log(`slugs=${switches.filter(s => s.status === 'downloaded').map(s => s.slug).join(' ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename ?? '')) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
