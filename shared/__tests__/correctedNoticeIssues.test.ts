import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-4175 guard: every agency whose cards say "We corrected an error…" from Atlas's correction notes (correctionNotices in its
 * config) links its own GitHub issue (in Atlas-Internal since CIV-4572), so the Learn more panel's Technical details link is never missing for one of them. An
 * overrideNote is not counted: it can be another kind of note (Glens Falls Transit's "now run by CDTA").
 */
describe('corrected-data agencies link their issue (CIV-4175)', () => {
  const dir = join(__dirname, '..', '..', 'config', 'agencies');
  // A config file holds one agency or a list of them.
  const configs = readdirSync(dir).filter(f => f.endsWith('.json'))
    .flatMap(f => [JSON.parse(readFileSync(join(dir, f), 'utf8'))].flat().filter(c => c && typeof c === 'object').map((c: Record<string, any>) => ({ f: `${f}${c.slug ? ` (${c.slug})` : ''}`, c })));
  // Atlas's own correction notes (CIV-1639), the notices CIV-4175's 11 issues were filed for.
  const corrected = configs.filter(({ c }) => Array.isArray(c.correctionNotices) && c.correctionNotices.length);
  it('finds the agencies that show the notice', () => { expect(corrected.length).toBeGreaterThan(0); });
  it.each(corrected.map(x => [x.f, x.c]))('%s has an Atlas issue link', (_f, c) => {
    const url = c.issueUrl ?? c.issueUrls?.[0];
    // CIV-4648: issues live in the private Atlas-Internal (CIV-4572).
    expect(url).toMatch(/^https:\/\/github\.com\/Transit-Atlas\/Atlas-Internal\/issues\/\d+$/);
  });
});
