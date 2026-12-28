import { describe, expect, it } from 'vitest';
import { type BuiltScript, dataThatMustNotShip } from '../devOnlyData';

const script = (name: string, file: string, renderedLength: number, over: Partial<BuiltScript> = {}): BuiltScript =>
  ({ fileName: `assets/${name}.js`, isEntry: false, imports: [], modules: { [`/repo/${file}`]: { renderedLength }, '/repo/shared/small.ts': { renderedLength: 900 } }, ...over });
/** The entry, which can't start without the "shared" script, which can't start without "base". */
const entry = script('index', 'src/main.tsx', 40_000, { isEntry: true, imports: ['assets/shared.js'] });

describe('CIV-7753: the build fails when a visitor would download data no page needs', () => {
  it.each(['shared', 'AgencyPage', 'geoWorker'])('the agency page list in the %s script', name => {
    expect(dataThatMustNotShip([entry, script(name, 'shared/data/agency-pages.json', 10)])).toEqual([expect.stringContaining('only the dev server reads')]);
  });

  it('any other big file in a script every page loads: the entry, one it needs, or one that one needs', () => {
    const big = ['shared/data/region-boundaries.json', 1_400_000] as const;
    expect(dataThatMustNotShip([script('index', ...big, { isEntry: true })])).toEqual([expect.stringContaining('region-boundaries.json (1400 KB)')]);
    expect(dataThatMustNotShip([entry, script('shared', ...big)])).toHaveLength(1);
    expect(dataThatMustNotShip([entry, script('shared', 'shared/a.ts', 10, { imports: ['assets/base.js'] }), script('base', ...big)])).toHaveLength(1);
  });

  it('not a big file loaded only where it is used, a library, or the small files every page shares', () => {
    expect(dataThatMustNotShip([entry, script('bustang', 'src/data/connections/bustang.json', 924_000), script('shared', 'shared/data/mcp-test-tally.json', 82_000, { imports: ['assets/vendor.js'] }),
      script('vendor', 'node_modules/react-dom/client.js', 180_000)])).toEqual([]);
  });
});
