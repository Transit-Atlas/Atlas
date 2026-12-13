import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// CIV-4911 (Ryan, 2026-12-09: "it sounds like we need to refactor then lol", "ngl i think it should be across all of atlas as
// whole"): every map in Atlas moves only through mapView.ts (moveMapView), with a reason; nothing else calls the camera.
const SRC = resolve(__dirname, '../../../..');
const OWNER = 'components/Interval/map/mapView.ts';
/** Files that may still move a map themselves, with why. Keep it short; a new entry needs a reason a reviewer accepts. */
const ALLOWED: Record<string, string> = {};
const CAMERA = /\.(flyTo|jumpTo|easeTo|fitBounds|setCenter|setZoom|panTo|zoomTo)\(/;

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const p = join(dir, e.name);
  if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : files(p);
  return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
});

describe('one owner of the map view (CIV-4911)', () => {
  it('no file outside mapView.ts calls flyTo, jumpTo, easeTo, fitBounds, setCenter, setZoom, panTo or zoomTo', () => {
    const offending = files(SRC).flatMap(f => {
      const rel = relative(SRC, f);
      if (rel === OWNER || ALLOWED[rel]) return [];
      return readFileSync(f, 'utf8').split('\n').map((line, i) => [line, i] as const)
        .filter(([line]) => CAMERA.test(line) && !/^\s*(\/\/|\*)/.test(line)).map(([, i]) => `${rel}:${i + 1}`);
    });
    expect(offending).toEqual([]);
  });

  it('has no reason for opening a mode or page: only the user, a first visit or a following map moves it', () => {
    const owner = readFileSync(join(SRC, OWNER), 'utf8');
    const reasons = [...owner.matchAll(/^\s*\| '([a-z-]+)'/gm)].map(m => m[1]);
    expect(reasons).toEqual(['first-visit', 'user-pick', 'user-zoom', 'user-locate', 'user-reset', 'follow-map', 'story-step', 'own-map', 'user-follow']);
    expect(reasons.some(r => /mode|page|open/.test(r))).toBe(false);
  });
});
