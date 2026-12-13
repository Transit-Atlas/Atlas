import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-4184 (#2188, raised before as #202 and #205): the search box's text and focus live in App, so every keystroke and
// focus re-rendered the whole map (about 10 ms a time, 40 ms on a slower machine). The map is memoised and App hands it
// only stable props, so typing re-renders the search box, not the map. An inline function or object in App's <Interval>
// props would quietly undo that on every keystroke.
const root = path.resolve(__dirname, '../../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('search typing stays off the map (CIV-4184)', () => {
  it('the map component is exported memoised', () => {
    expect(read('src/apps/Interval.tsx')).toMatch(/^export default memo\(Interval\);$/m);
  });

  it("App passes the map no inline function, object or array, and never the raw query", () => {
    const app = read('src/App.tsx');
    const start = app.indexOf('<Interval\n');
    expect(start).toBeGreaterThan(-1);
    const block = app.slice(start, app.indexOf('/>', start));
    const props = block.split('\n').filter(l => /^\s+\w+=\{/.test(l));
    expect(props.length).toBeGreaterThan(40);
    const offenders = props.filter(l => /=>|=\{\{|=\{\[/.test(l) || /\bquery=\{(?![^}]*deferredQuery)/.test(l));
    expect(offenders).toEqual([]);
  });

  it('the tile check after map idle waits for a free moment', () => {
    const src = read('src/components/Interval/map/useRouteTileStatus.ts');
    expect(src).not.toMatch(/map\.on\('idle', checkRouteTiles\)/);
    expect(src).toMatch(/map\.on\('idle', checkRouteTilesWhenFree\)/);
  });
});
