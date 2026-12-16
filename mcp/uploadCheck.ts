/**
 * What the MCP release upload sends, and how it is checked. CIV-6257: only files whose content differs from what the
 * release's mcp/ folder already holds are sent, judged by the content's hash, never by size or date. CIV-5857: after the
 * upload the folder is listed again and every built file, sent or skipped, is compared with it before the manifest goes
 * up, so a dropped, short or wrong file fails the step by name and the release (which needs the manifest) is never
 * published without it.
 */

/** The upload's concurrency: requests wait on R2's reply, not on bandwidth (45k files took 22 min at 6). */
export const MCP_UPLOAD_CONCURRENCY = 24;

/** How long a cache may keep an MCP file: the morning rebuild changes a live release's files in place (CIV-4852). */
export const MCP_FILE_CACHE_SECONDS = 300;

/** A built file's size and its content's MD5, which is what R2 gives as the ETag of a file sent in one piece. */
export interface BuiltFile { size: number; md5: string }
/** A file as R2 lists it. */
export interface ListedFile { size: number | null; etag?: string | null }

/** R2's content hash, or null when the listing gives none (a file sent in parts has "<hash>-<parts>", not its content's hash). */
const contentHash = (f: ListedFile): string | null => (f.etag && /^[0-9a-f]{32}$/.test(f.etag) ? f.etag : null);

/** The keys to send: every built file R2 doesn't list with the same content hash. With no hash to compare, it is sent. */
export function filesToSend(built: ReadonlyMap<string, BuiltFile>, listed: ReadonlyMap<string, ListedFile>): string[] {
  return [...built].filter(([key, file]) => {
    const there = listed.get(key);
    return !there || contentHash(there) !== file.md5;
  }).map(([key]) => key);
}

/** Each built file missing from the listing, or listed at another size or with other content, as "key: why". */
export function uploadProblems(built: ReadonlyMap<string, BuiltFile>, listed: ReadonlyMap<string, ListedFile>): string[] {
  const problems: string[] = [];
  for (const [key, file] of built) {
    const there = listed.get(key);
    if (!there) problems.push(`${key}: missing`);
    else if (there.size !== file.size) problems.push(`${key}: ${there.size} bytes in R2, ${file.size} built`);
    else if (contentHash(there) !== null && contentHash(there) !== file.md5) problems.push(`${key}: other content in R2 than built`);
  }
  return problems.sort();
}
