/**
 * CIV-6473 (Refactor everything, CIV-4858/CIV-5347): the Corridors band loading path is gone from the app. The Corridors
 * view was retired and `showCorridorBand` was false everywhere; the map's corridor line layer (useCorridorsLayer) stays.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : files(p);
    return /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

describe('the Corridors band loading path stays retired (CIV-6473)', () => {
  it('no app code loads, caches or filters corridor agency files', () => {
    const hits = files('src').flatMap(f => {
      const text = readFileSync(f, 'utf8');
      return ['showCorridorBand', 'fetchAgencyCorridors', 'getCachedAgencyCorridors', "'-corridors'", "-corridors')", "type === 'corridors'"]
        .filter(word => text.includes(word)).map(word => `${f}: ${word}`);
    });
    expect(hits).toEqual([]);
  });
});
