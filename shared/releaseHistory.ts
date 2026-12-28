/** Public list of every published data release, newest last. Written by publish-data-release. */
export const RELEASE_HISTORY_KEY = 'atlas/release-history.json';

export interface ReleaseHistoryEntry {
  releaseId: string;
  generatedAt: string;
  /** Set once Atlas went back past this release and then published another: the clean-up counts it as a way back only when nothing better is left (CIV-7822). */
  wentBackPast?: true;
}

/** Keeps only well-formed entries; anything else (including a non-array file) yields []. */
export function parseReleaseHistory(value: unknown): ReleaseHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const out: ReleaseHistoryEntry[] = [];
  for (const item of value) {
    const entry = item as Partial<ReleaseHistoryEntry> | null;
    if (!entry || typeof entry.releaseId !== 'string' || !entry.releaseId) continue;
    if (typeof entry.generatedAt !== 'string' || Number.isNaN(Date.parse(entry.generatedAt))) continue;
    out.push({ releaseId: entry.releaseId, generatedAt: entry.generatedAt, ...(entry.wentBackPast === true && { wentBackPast: true as const }) });
  }
  return out;
}

/**
 * The history file's text as its entries, for a script about to add to it or delete by it (CIV-7815): a missing file is an
 * empty list, and one that isn't a list, or holds an entry that can't be read, throws, so it is never overwritten or acted on.
 */
export function releaseHistoryFromText(text: string | null): ReleaseHistoryEntry[] {
  if (text === null) return [];
  let value: unknown;
  try { value = JSON.parse(text); } catch { /* the same as a file that isn't a list */ }
  const entries = parseReleaseHistory(value);
  if (!Array.isArray(value) || entries.length !== value.length) throw new Error(`${RELEASE_HISTORY_KEY} holds something other than releases, so it has to be mended by hand`);
  return entries;
}

/** Adds entries to the history, de-duplicating by releaseId (the existing entry wins) and sorting by date. */
export function appendReleaseHistory(existing: unknown, ...added: Array<Partial<ReleaseHistoryEntry>>): ReleaseHistoryEntry[] {
  const byId = new Map<string, ReleaseHistoryEntry>();
  for (const entry of [...parseReleaseHistory(existing), ...parseReleaseHistory(added)]) {
    if (!byId.has(entry.releaseId)) byId.set(entry.releaseId, entry);
  }
  return [...byId.values()].sort((a, b) => Date.parse(a.generatedAt) - Date.parse(b.generatedAt));
}

/** CIV-7822: a release on the list that is newer than the one being replaced was live and then gone back from. Neither the replaced one, live until now, nor the published one is. */
export function markWentBackPast(history: readonly ReleaseHistoryEntry[], replacedId: string | undefined, publishedId: string): ReleaseHistoryEntry[] {
  const replaced = history.find(e => e.releaseId === replacedId);
  return history.map(({ wentBackPast, ...entry }) => entry.releaseId !== publishedId && entry.releaseId !== replacedId && (wentBackPast || (replaced && Date.parse(entry.generatedAt) > Date.parse(replaced.generatedAt)))
    ? { ...entry, wentBackPast: true } : entry);
}
