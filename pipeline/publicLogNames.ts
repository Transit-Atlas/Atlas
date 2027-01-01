/**
 * CIV-7857, CIV-7853: agencies as a line in a public log gives them. GitHub's logs are public, so an agency that isn't on the
 * public site is only counted there.
 */
export function publicNames(slugs: readonly string[], publicSlugs: ReadonlySet<string> | ((slug: string) => boolean)): string {
  const isPublic = typeof publicSlugs === 'function' ? publicSlugs : (slug: string) => publicSlugs.has(slug);
  const named = slugs.filter(isPublic), hidden = slugs.length - named.length;
  return [...named, ...(hidden ? [hiddenCount(hidden)] : [])].join(', ');
}

const hiddenCount = (n: number) => `${n} not on the public site`;

/** The same as a list, one line each: `line` for an agency on the public site, and one last line counting the rest. */
export function publicLines<T>(agencies: readonly T[], isPublic: (agency: T) => boolean, line: (agency: T) => string): string[] {
  const named = agencies.filter(isPublic), hidden = agencies.length - named.length;
  return [...named.map(line), ...(hidden ? [`- ${hiddenCount(hidden)}`] : [])];
}
