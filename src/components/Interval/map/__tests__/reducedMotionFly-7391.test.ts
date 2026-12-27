// CIV-7391: MapLibre skips a move's animation for people who asked for less motion, unless the move is marked essential.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (e.name === '__tests__' ? [] : sources(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

it('no map move overrides the visitor’s request for less motion', () => {
  const src = join(__dirname, '../../../..');
  const files = sources(src);
  expect(files.length).toBeGreaterThan(100);
  expect(files.filter(f => /\bessential:\s*true\b/.test(readFileSync(f, 'utf8')))).toEqual([]);
});
