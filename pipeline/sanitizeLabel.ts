/** CIV-4589: a label safe for an R2 key or file name (letters, digits, - and _; at most 80 characters; "unknown" when empty). Shared by the backfill scripts. */
export function sanitizeLabel(s: string | null | undefined): string {
  return (s ?? 'unknown').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'unknown';
}
