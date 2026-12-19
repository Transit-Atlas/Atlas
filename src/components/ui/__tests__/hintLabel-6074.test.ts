// CIV-6074 (Ryan, of "Engaged visits" and its dotted underline: "Hovering over this shows me nothing"): a dotted
// explanation is HintLabel, shown at once on hover, keyboard focus or tap. A browser `title` waits a second, never
// opens by keyboard or touch, and looked like nothing, so no file marks a dotted explanation of its own.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('the dotted explanation is HintLabel (CIV-6074)', () => {
  it('no other file marks a dotted explanation (cursor-help)', () => {
    const marked = files(SRC)
      .filter(f => readFileSync(f, 'utf8').includes('cursor-help'))
      .map(f => relative(SRC, f));
    expect(marked).toEqual(['components/ui/HintLabel.tsx']);
  });

  it('HintLabel shows its hint at once on hover, focus or tap, as a tooltip, never as a browser title', () => {
    const src = readFileSync(join(SRC, 'components/ui/HintLabel.tsx'), 'utf8');
    expect(src).toMatch(/role="tooltip"/);
    expect(src).toMatch(/onPointerEnter/);
    expect(src).toMatch(/onFocus/);
    expect(src).toMatch(/onClick/);
    expect(src).not.toContain('title={hint}');
  });
});
