/**
 * CIV-5734 (Ryan, on Studio Live, Halifax: "when i hover my hosue over it the pointer doesnt change feel like this is not
 * the first time i said this"; "is this an issue elsewhere in the app too do we need to refactor"): every map's hover
 * cursor goes through one place (mapPointer.ts). Each clickable layer adds its test; no map sets the cursor by hand, so no
 * handler can clear a pointer another set (CIV-5458 came back on Studio Live that way).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addMapPointerTest, refreshMapPointer } from '../mapPointer';

// The hover tests run once per frame (mapPointer.ts), so the moves queue on a frame clock the test drives.
let frames: Array<(time: number) => void> = [];
const flushFrames = () => { const pending = frames; frames = []; pending.forEach(cb => cb(0)); };

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { if (id >= 1 && id <= frames.length) frames[id - 1] = () => {}; });
});
afterEach(() => vi.unstubAllGlobals());

function fakeMap() {
  const handlers: Record<string, ((e: { point: { x: number; y: number } }) => void)[]> = {};
  const canvas = { style: { cursor: '' } };
  return {
    canvas,
    move: (x: number, y: number) => (handlers.mousemove ?? []).forEach(h => h({ point: { x, y } })),
    out: () => (handlers.mouseout ?? []).forEach(h => h({ point: { x: 0, y: 0 } })),
    count: (t: string) => (handlers[t] ?? []).length,
    map: {
      getCanvas: () => canvas,
      on: (t: string, h: never) => { (handlers[t] ??= []).push(h); },
      off: (t: string, h: never) => { handlers[t] = (handlers[t] ?? []).filter(x => x !== h); },
    } as never,
  };
}

describe('one hover cursor per map (CIV-5734)', () => {
  it('a Studio Live line keeps the pointer when the vehicle hover answers later with no vehicle', () => {
    const f = fakeMap();
    addMapPointerTest(f.map, p => p.x < 10); // Studio's own line under the mouse at x < 10
    let overVehicle = false;
    addMapPointerTest(f.map, () => overVehicle);
    f.move(5, 5);
    flushFrames();
    expect(f.canvas.style.cursor).toBe('pointer');
    overVehicle = false;
    refreshMapPointer(f.map); // the vehicle pick, a frame later: no vehicle
    expect(f.canvas.style.cursor).toBe('pointer');
    f.move(50, 5);
    flushFrames();
    expect(f.canvas.style.cursor).toBe('');
    overVehicle = true;
    refreshMapPointer(f.map);
    expect(f.canvas.style.cursor).toBe('pointer');
    f.out();
    expect(f.canvas.style.cursor).toBe('');
  });

  it('one handler per map, gone with its last test', () => {
    const f = fakeMap();
    const a = addMapPointerTest(f.map, () => true);
    const b = addMapPointerTest(f.map, () => false);
    expect(f.count('mousemove')).toBe(1);
    f.move(1, 1);
    a();
    expect(f.canvas.style.cursor).toBe('');
    b();
    expect(f.count('mousemove')).toBe(0);
  });

  it('many moves in one frame run the tests once, at the newest point', () => {
    const f = fakeMap();
    const seen: number[] = [];
    addMapPointerTest(f.map, p => { seen.push(p.x); return p.x > 20; });
    f.move(1, 1);
    f.move(2, 1);
    f.move(30, 1);
    expect(seen).toEqual([]);
    flushFrames();
    expect(seen).toEqual([30]);
    expect(f.canvas.style.cursor).toBe('pointer');
    f.move(4, 1);
    flushFrames();
    expect(seen).toEqual([30, 4]);
    expect(f.canvas.style.cursor).toBe('');
  });

  it('leaving the map cancels the queued pass instead of applying it stale', () => {
    const f = fakeMap();
    const seen: number[] = [];
    addMapPointerTest(f.map, p => { seen.push(p.x); return true; });
    f.move(30, 1);
    f.out();
    expect(f.canvas.style.cursor).toBe('');
    flushFrames();
    expect(seen).toEqual([]);
    expect(f.canvas.style.cursor).toBe('');
  });
});

const SRC = join(import.meta.dirname, '..', '..', '..', '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : files(p);
  return /\.tsx?$/.test(n) ? [p] : [];
});
const sources = files(SRC).map(p => ({ path: relative(SRC, p), text: readFileSync(p, 'utf8') }));
// A click handler that only closes something (the right-click menu) picks nothing, so it needs no pointer.
const CLICK_WITHOUT_PICK = new Set(['components/Interval/map/useMapContextMenu.ts']);

describe('no map sets its cursor by hand (CIV-5734)', () => {
  it('only mapPointer.ts writes a map canvas cursor', () => {
    const writers = sources.filter(s => s.path !== 'components/Interval/map/mapPointer.ts' && /getCanvas\(\)\.style\.cursor\s*=/.test(s.text)).map(s => s.path);
    expect(writers).toEqual([]);
  });
  it('every map layer that answers a click adds a pointer test', () => {
    const missing = sources.filter(s => /\b\w+\.on\('click'/.test(s.text) && !CLICK_WITHOUT_PICK.has(s.path) && !/addMapPointerTest\(/.test(s.text)).map(s => s.path);
    expect(missing).toEqual([]);
  });
});
