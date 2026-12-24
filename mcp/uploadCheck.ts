/**
 * The MCP release upload's shared values. What it sends and how it is checked are in releaseReuse.ts: CIV-6257, CIV-6370
 * (only files not already served with the same content, judged by the content's hash, never by size or date) and CIV-5857
 * (every built file is checked where it is served before the manifest goes up).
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
export const listedHash = (f: ListedFile): string | null => (f.etag && /^[0-9a-f]{32}$/.test(f.etag) ? f.etag : null);
