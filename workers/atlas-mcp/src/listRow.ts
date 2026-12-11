// 2026-12-10: a helper reading the tester list printed three Internal links' tokens; they were rotated.
/** The tester list's row: an Internal link's full link only when the caller asks for links (?links=1); otherwise whether it has one. */
export function listRow<T extends { full_link?: unknown }>(t: T, withLinks: boolean): Omit<T, 'full_link'> & { full_link?: unknown; has_full_link: boolean } {
  const { full_link, ...rest } = t;
  return withLinks ? { ...rest, full_link, has_full_link: full_link != null } : { ...rest, has_full_link: full_link != null };
}
