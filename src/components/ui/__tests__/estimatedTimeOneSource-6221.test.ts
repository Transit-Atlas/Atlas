import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ESTIMATED_TIME_HINT, ESTIMATED_TIME_PREFIX } from '../../../../shared/noticeCopy';

// CIV-6221 (Ryan, 2026-12-20, picked 1): a stop time Atlas worked out reads "about 7:42 AM" with one explanation. The word and
// the sentence live in shared/noticeCopy/cards.ts; the stop card and the MCP import them. Typed anywhere else fails.
const ROOT = join(__dirname, '../../../..');
const OWN = 'shared/noticeCopy/cards.ts';
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === 'node_modules' || n === '__tests__' ? [] : files(p);
  return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
});
// "about ${amount}" for a length of time is a different use; only the bare word, or one placed before a clock time, counts.
const PREFIX_LITERAL = /['"`]about ['"`]|`about \$\{[^}]*(?:clockTime|hourTime)/;

describe('the estimated-time copy has one source (CIV-6221)', () => {
  const sources = ['src', 'shared', 'mcp'].flatMap(d => files(join(ROOT, d))).filter(p => relative(ROOT, p) !== OWN)
    .map(p => ({ rel: relative(ROOT, p), text: readFileSync(p, 'utf8') }));

  it('says what Ryan picked', () => {
    expect(ESTIMATED_TIME_PREFIX).toBe('about ');
    expect(ESTIMATED_TIME_HINT).toBe('The agency times only some stops. Atlas worked this time out from the distance between them.');
    expect(ESTIMATED_TIME_HINT).not.toContain(';');
  });
  it('the explanation sentence is typed nowhere else in src, shared or mcp', () => {
    expect(sources.filter(f => f.text.includes('Atlas worked this time out')).map(f => f.rel)).toEqual([]);
  });
  it('the "about " prefix is typed nowhere else in src, shared or mcp', () => {
    expect(sources.filter(f => PREFIX_LITERAL.test(f.text)).map(f => f.rel)).toEqual([]);
  });
  it("every page's stop card gets the agencies whose times Atlas worked out, through the one shared props build", () => {
    const hook = readFileSync(join(ROOT, 'src/components/Interval/sidebar/useStopCardData.ts'), 'utf8');
    expect(hook.slice(hook.indexOf('export function stopCardDataProps'))).toContain('estimatedAgencies: d.estimatedAgencies');
  });
});
