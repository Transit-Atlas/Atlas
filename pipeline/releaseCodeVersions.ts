/**
 * CIV-7370: how old each agency's file in a release really is. The release's `codeVersion` names the code that put the release
 * together, while each agency's route file names the commit it was built from (builtFrom.commit, agencyFeeds.ts buildStamp).
 * publish-data-release counts the files by that commit, writes the count into the release pointer and prints it. It says which code
 * wrote the file being served: a file newer code would rebuild exactly the same is kept, and still counts under the older commit.
 */
export interface AgenciesByCode {
  /** The commit the files were built from; null for files that don't name one, which are never taken for the newest. */
  commit: string | null;
  /** That commit's date (ISO), or null when it can't be read. */
  date: string | null;
  agencies: number;
}

/** The commit named in the builtFrom stamp at the head of an agency file, or null when it names none. */
export function builtCommitOf(head: string): string | null {
  const stamp = head.match(/"builtFrom":(\{[^{}]*\})/);
  if (!stamp) return null;
  try {
    const { commit } = JSON.parse(stamp[1]) as { commit?: unknown };
    return typeof commit === 'string' && commit ? commit : null;
  } catch {
    return null;
  }
}

/** How much of an agency file to read for its stamp. Service carried over from another week is written before it: up to 18 KB on December 25 (Calgary). */
export const STAMP_BYTES = [64 * 1024, 4 * 1024 * 1024] as const;

/** Whether the part read reaches the file's stamp or, past where one would be, its routes: a file cut off before both can't be called unstamped. */
export const readsPastStamp = (head: string) => /"builtFrom":\{[^{}]*\}|"features":\[/.test(head);

/** The agencies counted by commit: newest first, then commits with no readable date, then the files that name none. */
export function agenciesByCode(commits: ReadonlyArray<string | null>, dateOf: (commit: string) => string | null): AgenciesByCode[] {
  const counts = new Map<string | null, number>();
  for (const commit of commits) counts.set(commit, (counts.get(commit) ?? 0) + 1);
  const at = (row: AgenciesByCode) => (row.date ? Date.parse(row.date) : row.commit ? -1 : -2);
  return [...counts]
    .map(([commit, agencies]) => ({ commit, date: commit ? dateOf(commit) : null, agencies }))
    .sort((a, b) => at(b) - at(a) || b.agencies - a.agencies);
}

/** The count as lines for the publish run's log and summary. */
export function codeVersionLines(rows: readonly AgenciesByCode[]): string[] {
  return rows.map(({ commit, date, agencies }) => {
    const code = commit ? `${commit.slice(0, 10)} (${date?.slice(0, 10) ?? 'date not known'})` : 'unknown (the file names no version)';
    return `${agencies} ${agencies === 1 ? 'agency' : 'agencies'} built by ${code}`;
  });
}

/** The agencies whose route file isn't there: named beside the count, never dropped from it without a word. No line where every file is there. */
export function noFileLine(slugs: readonly string[]): string[] {
  return slugs.length ? [`${slugs.length} ${slugs.length === 1 ? 'agency has' : 'agencies have'} no route file in the release, so not counted: ${[...slugs].sort().join(', ')}`] : [];
}
