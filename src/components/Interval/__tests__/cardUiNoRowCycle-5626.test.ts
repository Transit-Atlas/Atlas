import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-5626: RouteDirectionRow imports its badges from the cardUi barrel, so cardUi (and its cardUi/ parts) must never
// import or re-export RouteDirectionRow back: the cycle made which module loads first depend on who imports first.
// Users import the row from './RouteDirectionRow' directly.
const DIR = 'src/components/Interval';
const files = [`${DIR}/cardUi.tsx`, ...readdirSync(`${DIR}/cardUi`).filter(f => /\.tsx?$/.test(f)).map(f => `${DIR}/cardUi/${f}`)];

describe('cardUi never imports RouteDirectionRow (CIV-5626)', () => {
  it.each(files)('%s', file => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/from\s+['"][./]*(?:\.\.\/)?RouteDirectionRow['"]/);
  });
});
