/**
 * CIV-5857: after the MCP files upload (24 at a time), the release's mcp/ prefix is listed and compared with the local
 * build before the manifest goes up, so a dropped or short file fails the step by name and the release (which needs the
 * manifest) is never published without it.
 */

/** The upload's concurrency: requests wait on R2's reply, not on bandwidth (45k files took 22 min at 6). */
export const MCP_UPLOAD_CONCURRENCY = 24;

/** Each local file missing from the listing or listed at another size, as "key: why". */
export function uploadProblems(local: ReadonlyMap<string, number>, remote: ReadonlyMap<string, number | null>): string[] {
  const problems: string[] = [];
  for (const [key, size] of local) {
    if (!remote.has(key)) problems.push(`${key}: missing`);
    else if (remote.get(key) !== size) problems.push(`${key}: ${remote.get(key)} bytes in R2, ${size} built`);
  }
  return problems.sort();
}
