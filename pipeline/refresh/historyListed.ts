import { HISTORY_CONFIG_KEY } from '../historyPublishLib.js';
import { r2Get } from '../r2.js';

let listed: Promise<ReadonlySet<string>> | undefined;

/** The agencies in the published History file. A missing or unreadable file lists none, loudly. */
export async function readHistoryListedSlugs(read: (key: string) => Promise<string | null> = r2Get): Promise<ReadonlySet<string>> {
  try {
    const rows: unknown = JSON.parse(await read(HISTORY_CONFIG_KEY) ?? 'null');
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('not a list of agencies');
    return new Set(rows.map(r => String((r as { slug?: unknown }).slug)));
  } catch (err) {
    console.warn(`::warning title=History sidecars::${HISTORY_CONFIG_KEY} could not be read (${(err as Error).message}); this run writes no History sidecar`);
    return new Set();
  }
}

/**
 * CIV-5984: whether the refresh writes this agency's History sidecar (with ATLAS_HISTORY_V2=1): only an agency already in
 * the published History file. One sidecar reading is enough to publish a route, so writing one for every agency the
 * refresh reads (about 600) would add them all to History; adding an agency stays its own approved step. Read once a run.
 */
export async function isHistoryListed(slug: string): Promise<boolean> {
  return (await (listed ??= readHistoryListedSlugs())).has(slug);
}
