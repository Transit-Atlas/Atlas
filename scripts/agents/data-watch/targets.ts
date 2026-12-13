/**
 * CIV-4028: the pages the weekly data watch reads, from the repo's own config.
 *
 * - Terms: each agency's `dataLicense.url` (the config's copy of the licence table's Licence URL). It is
 *   usually the agency's GTFS or developer page, so a new feed announced there shows up too.
 * - Zones: each on-demand service's `area.sourceUrl`, the page its zone map and hours came from.
 *
 * One page can serve several agencies (BC Transit's terms cover every system), so targets are per URL.
 * Homepages (`websiteUrl`) are left out: they change every week for reasons that are never a hit.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type TargetKind = 'terms' | 'zones';

export interface WatchTarget {
  url: string;
  kind: TargetKind;
  /** Agency slugs this page covers, sorted. */
  slugs: string[];
}

interface AgencyConfig { slug?: string; dataLicense?: { url?: string | null } | null }
interface OnDemandConfig { slug?: string; area?: { sourceUrl?: string | null } | null }

function readJsonDir<T>(dir: string): Array<{ file: string; data: T }> {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((file) => {
      const data = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      // A few config files are arrays or lists (order.json); only agency objects count.
      return data && typeof data === 'object' && !Array.isArray(data) ? [{ file, data: data as T }] : [];
    });
}

export function isWatchableUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname;
  } catch {
    return false;
  }
}

/** Builds the watch list. Hidden agencies are included: a hidden agency's terms can still change. */
export function watchTargets(root: string): WatchTarget[] {
  const byKey = new Map<string, WatchTarget>();
  const add = (kind: TargetKind, url: string, slug: string) => {
    const key = `${kind} ${url}`;
    const t = byKey.get(key) ?? { url, kind, slugs: [] };
    if (!t.slugs.includes(slug)) t.slugs.push(slug);
    byKey.set(key, t);
  };
  for (const { file, data } of readJsonDir<AgencyConfig>(join(root, 'config/agencies'))) {
    const url = data.dataLicense?.url;
    if (isWatchableUrl(url)) add('terms', url, data.slug ?? file.replace(/\.json$/, ''));
  }
  for (const { file, data } of readJsonDir<OnDemandConfig>(join(root, 'config/on-demand'))) {
    const url = data.area?.sourceUrl;
    if (isWatchableUrl(url)) add('zones', url, data.slug ?? file.replace(/\.json$/, ''));
  }
  return [...byKey.values()]
    .map((t) => ({ ...t, slugs: [...t.slugs].sort() }))
    .sort((a, b) => (a.kind + a.url).localeCompare(b.kind + b.url));
}
