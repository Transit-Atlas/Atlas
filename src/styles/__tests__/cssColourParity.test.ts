import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCENT_COLOUR, BORDER_PRIMARY, LATE_RED, PAGE_BACKGROUND, TEXT_ON_DARK, TEXT_ON_LIGHT } from '../../../shared/rules/colours';

// CIV-4868: the stylesheet's colour tokens that code also needs (map paint and canvas can't read CSS variables) are typed
// twice, once in index.css and once in shared/rules/colours.ts. This keeps the two the same.
const css = readFileSync(join(__dirname, '..', 'index.css'), 'utf8');
const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} block`);
  return css.slice(at, css.indexOf('}', at));
};
const token = (selector: string, name: string) => block(selector).match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim().toLowerCase();

describe('CSS colour tokens match shared/rules/colours.ts (CIV-4868)', () => {
  it.each([
    [':root', 'bg-app', PAGE_BACKGROUND],
    [':root', 'text-primary', TEXT_ON_LIGHT],
    ["[data-theme='dark']", 'text-primary', TEXT_ON_DARK],
    [':root', 'accent', ACCENT_COLOUR.light],
    ["[data-theme='dark']", 'accent', ACCENT_COLOUR.dark],
    [':root', 'border-primary', BORDER_PRIMARY.light],
    ["[data-theme='dark']", 'border-primary', BORDER_PRIMARY.dark],
    [':root', 'strip-delay-2', LATE_RED],
  ])('%s --%s is %s', (selector, name, value) => {
    expect(token(selector, name)).toBe(value.toLowerCase());
  });
});
