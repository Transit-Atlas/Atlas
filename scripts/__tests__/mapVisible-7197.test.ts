import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { MAP_PROBE, mapHiddenProblems, type MapReading } from '../ci/mapVisibleRules';

/** The probe run on a page with these styles. jsdom has styles but no layout, so sizes and what is on top are given. */
function read(css: string, layout: { width?: number; height?: number; onTop?: boolean } = {}): MapReading {
  const { window } = new JSDOM(`<style>${css}</style><div id="root"><div class="shell"><div class="maplibregl-map"><canvas class="maplibregl-canvas"></canvas></div></div></div>`);
  const { document } = window;
  const box = { width: layout.width ?? window.innerWidth, height: layout.height ?? window.innerHeight };
  window.Element.prototype.getBoundingClientRect = () => box as DOMRect;
  document.elementFromPoint = () => document.querySelector(layout.onTop === false ? '#root' : 'canvas');
  return new Function('window', 'document', 'getComputedStyle', `return ${MAP_PROBE}`)(window, document, window.getComputedStyle.bind(window)) as MapReading;
}
const problems = (...args: Parameters<typeof read>) => mapHiddenProblems(read(...args));

describe('the map is on screen (CIV-7197)', () => {
  it('passes a map that fills the screen', () => {
    expect(problems('')).toEqual([]);
  });

  it('catches the planted fault, .maplibregl-map { display: none }', () => {
    expect(problems('.maplibregl-map { display: none }')[0]).toMatch(/^display: none on div\.maplibregl-map/);
  });

  it('catches a hidden parent, visibility and opacity', () => {
    expect(problems('.shell { display: none }')[0]).toMatch(/^display: none on div\.shell/);
    expect(problems('.shell { visibility: hidden }')).toContain('visibility: hidden on the map');
    expect(problems('#root { opacity: 0 }')[0]).toMatch(/^opacity 0\.00 on the map/);
  });

  it('catches a map with no height, one covered or off screen, and no map at all', () => {
    expect(problems('', { height: 0 })[0]).toMatch(/^the map is \d+ x 0 /);
    expect(problems('', { onTop: false })).toEqual(['the map is on top at only 0 of 49 places on the screen']);
    expect(mapHiddenProblems({ ...read(''), found: false })).toEqual(['the page has no map']);
  });

  it('is run by the build check the merge checks run', () => {
    const sh = readFileSync(new URL('../ops/check-vercel.sh', import.meta.url), 'utf8');
    expect(sh).toContain('npx tsx scripts/ci/mapVisible.ts "$TMP/dist"');
  });
});
