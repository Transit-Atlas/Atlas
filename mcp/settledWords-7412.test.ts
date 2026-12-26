import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STUDIO_FLEET_PAGE } from '../shared/pageNames';
import { DEFAULT_SHARE_IMAGE } from '../shared/sharePreview';

/**
 * CIV-7412: the December 11 wording picks (CIV-4684) were logged as done while their commit was never merged. The two that
 * are easy to type wrongly again are read from the files here, with the one picture description index.html has to copy.
 */
const ROOT = resolve(import.meta.dirname, '..');
const files = ['mcp', 'shared'].flatMap(dir => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
  .filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map(f => `${dir}/${f}`));
const linesWith = (wrong: RegExp, kept: string[]) => kept.flatMap(f => readFileSync(join(ROOT, f), 'utf8').split('\n')
  .flatMap((line, i) => (wrong.test(line) ? [`${f}:${i + 1}`] : [])));

describe('the settled words (CIV-4684, CIV-7412)', () => {
  it('reads the files', () => {
    expect(files.length).toBeGreaterThan(300);
    expect(files).toContain('shared/noticeCopy/live.ts');
  });

  it('"cutoff", never "cut-off", in the MCP and the shared words', () => {
    expect(linesWith(/cut-off/i, files)).toEqual([]);
  });

  it("the MCP names Atlas Studio's Fleet page from the one constant", () => {
    expect(STUDIO_FLEET_PAGE).toBe("Atlas Studio's Fleet page");
    // Whole-line comments may shorten it; what a person reads may not.
    expect(linesWith(/^(?!\s*(\/\/|\*|\/\*)).*(Studio|\})(['’]s)? Fleet\b/, files.filter(f => f.startsWith('mcp/')))).toEqual([]);
  });

  it("the home page's share picture is described as every other page describes it", () => {
    expect(readFileSync(join(ROOT, 'index.html'), 'utf8')).toContain(`<meta property="og:image:alt" content="${DEFAULT_SHARE_IMAGE.alt}" />`);
  });
});
