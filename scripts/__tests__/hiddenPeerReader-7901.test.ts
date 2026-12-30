import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-7901: the release check asks for hidden agencies through their own reader. Without it the answers stay the same, but every run asks the
 * live release for about 200 agencies it doesn't hold, and nothing would show. Reads pipeline/ as text; scripts/ops/guard-tests.txt lists it.
 */
const DIR = join(new URL('../..', import.meta.url).pathname, 'pipeline');
const HIDDEN = /getHiddenLive: (readHiddenPeer\b|hiddenPeerReader\(|cachedSummaryReader\(slug => readLiveSummary\(slug, \w+, \['atlas'\]\)\))/;
const CALL = /(?<!function )\bevaluateRun\(\{/g;

/** Each call of the release check in the text: whether its own settings, up to the brace that closes them, name the hidden agencies' reader. */
function calls(text: string): boolean[] {
  return [...text.matchAll(CALL)].map(m => {
    const from = m.index + m[0].length;
    let depth = 1, end = from;
    while (depth > 0 && end < text.length) { depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0; end++; }
    return HIDDEN.test(text.slice(from, end));
  });
}

describe("the release check's reader of hidden agencies (CIV-7901)", () => {
  const files = readdirSync(DIR, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts') && !f.includes('__tests__'))
    .map(file => ({ file, text: readFileSync(join(DIR, file), 'utf8') }));
  const found = files.flatMap(({ file, text }) => calls(text).map(ok => ({ file, ok })));

  it('is given by every program that runs the check', () => {
    expect(found.filter(c => !c.ok).map(c => c.file)).toEqual([]);
    expect(found.map(c => c.file).sort()).toEqual(['refresh/refreshAgency.ts', 'release-diff.ts', 'releaseGateRun.ts', 'reprocess-derived-artifacts.ts']);
  });

  it('is the shared one wherever it is made', () => {
    const made = files.flatMap(({ file, text }) => [...text.matchAll(/\breadHiddenPeer = (\w+)\(/g)].map(m => `${file}: ${m[1]}`));
    expect(made.sort()).toEqual(['refresh/state.ts: hiddenPeerReader', 'reprocess-derived-artifacts.ts: hiddenPeerReader']);
  });

  it('is missed when a call leaves it out, or passes the reader that asks the live release', () => {
    const call = (line: string) => calls(`await evaluateRun({ candidates: [{ slug }], getLive, ${line} registry }); const later = { getHiddenLive: readHiddenPeer };`);
    expect([call('getHiddenLive: readHiddenPeer,'), call(''), call('getHiddenLive: getLive,')]).toEqual([[true], [false], [false]]);
  });
});
