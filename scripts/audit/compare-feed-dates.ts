#!/usr/bin/env npx tsx
/**
 * CIV-1684: before/after comparison of two versions of an agency's schedule, each read at a fixed date.
 * Local only: reads two GTFS zips, writes tmp/feed-compare/<slug>.{json,md} (tmp/ is gitignored).
 * Nothing goes to R2.
 *
 * Usage:
 *   npx tsx scripts/audit/compare-feed-dates.ts --slug <slug> --before <zip>[@<YYYY-MM-DD>] --after <zip>[@<YYYY-MM-DD>] [--json <out.json>]
 *
 * --json also writes the Studio "Schedule Changes" page's file (shared/studioBeforeAfter.ts, CIV-1715), e.g.
 * tmp/studio/<slug>-before-after.json, which only the Vite dev server serves.
 * --earlier-season yes|no goes into that file: whether a saved file holds an earlier week of the newer side's season (CIV-7510).
 * --slug reads config/agencies/<slug>.json (when present) so preprocess and excludes match the map.
 * A date whose service the pipeline does not read (see dateReadProblem in pipeline/feedCompare.ts)
 * stops the run with a message instead of reporting zeros. A side with no @date reads the week the pipeline picks, as the map does.
 * The pipeline switches are the publish job's (pipeline/publishFlags.ts, #1708), so the files read routes as the
 * published map does; ATLAS_PUBLISH_FLAGS=none leaves them as the shell set them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { agencyProcessOptions, type AgencyFeedConfig } from '../../pipeline/agencyFeeds.js';
import { compareFeedSides, comparisonMarkdown, DateNotReadError, readFeedSide } from '../../pipeline/feedCompare.js';
import type { ProcessOptions } from '../../pipeline/process-core.js';
import { studioBeforeAfterFile } from '../../shared/studioBeforeAfter.js';
import { applyPublishFlags } from '../../pipeline/publishFlags.js';
import { dirname } from 'node:path';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const usage = 'Usage: npx tsx scripts/audit/compare-feed-dates.ts --slug <slug> --before <zip>[@<YYYY-MM-DD>] --after <zip>[@<YYYY-MM-DD>] [--json <out.json>]';

/** A zip with no @date reads the week the pipeline picks for it, as the map does (readFeedSide). */
function side(value: string | undefined): { zip: string; date: string | null } {
  if (!value) { console.error(usage); process.exit(1); }
  const at = value.lastIndexOf('@');
  const dated = at > 0 && /^[\d-]{8,10}$/.test(value.slice(at + 1));
  const zip = dated ? value.slice(0, at) : value;
  if (!existsSync(zip)) { console.error(`No such file: ${zip}`); process.exit(1); }
  return { zip, date: dated ? value.slice(at + 1) : null };
}

const slug = option('--slug');
if (!slug) { console.error(usage); process.exit(1); }
const before = side(option('--before'));
const after = side(option('--after'));

const configPath = resolve('config/agencies', `${slug}.json`);
const options: ProcessOptions = existsSync(configPath)
  ? agencyProcessOptions(JSON.parse(readFileSync(configPath, 'utf8')) as AgencyFeedConfig)
  : { slug };

try {
  applyPublishFlags();
  const b = await readFeedSide(readFileSync(before.zip), before.date, options);
  const a = await readFeedSide(readFileSync(after.zip), after.date, options);
  const cmp = compareFeedSides(slug, { ...b, file: basename(before.zip) }, { ...a, file: basename(after.zip) });
  const dir = resolve('tmp/feed-compare');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${slug}.json`), `${JSON.stringify({ comparison: cmp, before: b, after: a }, null, 1)}\n`);
  const md = comparisonMarkdown(cmp);
  writeFileSync(resolve(dir, `${slug}.md`), `${md}\n`);
  console.log(md);
  console.log(`\nWrote tmp/feed-compare/${slug}.json and .md`);
  const studioOut = option('--json');
  if (studioOut) {
    mkdirSync(dirname(resolve(studioOut)), { recursive: true });
    const earlier = option('--earlier-season');
    const file = { ...studioBeforeAfterFile(cmp, { before: b, after: a }), ...(earlier ? { earlierSeason: earlier === 'yes' } : {}) };
    writeFileSync(resolve(studioOut), `${JSON.stringify(file, null, 1)}\n`);
    console.log(`Wrote ${studioOut}`);
  }
} catch (err) {
  if (err instanceof DateNotReadError) { console.error(err.message); process.exit(2); }
  throw err;
}
