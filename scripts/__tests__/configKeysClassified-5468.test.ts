import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { EXCEPTION_KINDS, NON_EXCEPTION_KEYS } from '../audit/agencyExceptions';

// CIV-5468: the TTC write refresh's config change (PR #2376) failed check:agency-exceptions because the refresh wrote a
// new key (lastProcessConfigKey) the audit didn't know. Every key the pipeline writes into an agency's meta or config is
// classified, read from the feed-meta type and the writers' own assignments.
describe('every agency config key the pipeline writes is classified (CIV-5468)', () => {
  const classified = (k: string) => k in EXCEPTION_KINDS || NON_EXCEPTION_KEYS.has(k);
  const metaType = readFileSync('pipeline/refreshMeta.ts', 'utf8');
  const fields = metaType.slice(metaType.indexOf('export interface FeedMetaFields'), metaType.indexOf('\n}', metaType.indexOf('export interface FeedMetaFields')));
  const fieldKeys = [...fields.matchAll(/^\s{2}(\w+)\??:/gm)].map(m => m[1]);
  const written = ['pipeline/refresh/refreshAgency.ts', 'pipeline/reprocess-derived-artifacts.ts', 'pipeline/refreshMeta.ts']
    .flatMap(f => [...readFileSync(f, 'utf8').matchAll(/\b(?:agency|source)\.(\w+)\s*=(?!=)/g)].map(m => m[1]));
  it('reads some keys from each source', () => {
    expect(fieldKeys).toContain('lastFeedContentKey');
    expect(written).toContain('lastProcessConfigKey');
  });
  it('classifies every one', () => {
    expect([...new Set([...fieldKeys, ...written])].filter(k => !classified(k))).toEqual([]);
  });
});
