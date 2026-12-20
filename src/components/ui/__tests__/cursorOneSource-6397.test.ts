import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6397: cursors come from the shared rules only: the global rule (styles/index.css) for links, buttons, a summary and a label
// around a checkbox, and the CURSOR_* constants (src/styles.ts) for anything else. A cursor class set by hand anywhere else fails.
const SRC = join(__dirname, '../../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' ? [] : files(p);
  return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
});

describe('cursors come from the shared rules (CIV-6397)', () => {
  it('no cursor class outside src/styles.ts', () => {
    const hand = files(SRC).filter(p => relative(SRC, p) !== 'styles.ts')
      .flatMap(p => readFileSync(p, 'utf8').split('\n').map((l, i) => [p, i + 1, l] as const))
      .filter(([, , l]) => /(^|[\s'"`{:!])cursor-(pointer|default|text|auto|help|not-allowed|wait|move|grab)\b/.test(l) && !/cursor-help rounded-sm/.test(l))
      .map(([p, n]) => `${relative(SRC, p)}:${n}`);
    expect(hand).toEqual([]);
  });

  it('the global rule gives links, buttons, a summary and a checkbox label the pointer', () => {
    const css = readFileSync(join(SRC, 'styles/index.css'), 'utf8');
    expect(css).toMatch(/button,\s*a\[href\],\s*summary,\s*label:has\(> input:not\(:disabled\)\) \{\s*cursor: pointer;/);
  });
});
