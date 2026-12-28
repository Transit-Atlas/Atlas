import { describe, expect, it } from 'vitest';
import { type BuiltScript, dataThatMustNotShip } from '../devOnlyData';

const script = (name: string, file: string, renderedLength: number): BuiltScript => ({ name, fileName: `assets/${name}-x.js`, modules: { [`/repo/${file}`]: { renderedLength }, '/repo/shared/small.ts': { renderedLength: 900 } } });

describe('CIV-7753: the build fails when a visitor would download data no page needs', () => {
  it.each(['shared', 'AgencyPage', 'agencyPageDevData'])('the agency page list in the %s script', name => {
    expect(dataThatMustNotShip([script(name, 'shared/data/agency-pages.json', 10)])).toEqual([expect.stringContaining('only the dev server reads')]);
  });

  it('any other big file in the script every page loads', () => {
    expect(dataThatMustNotShip([script('shared', 'shared/data/region-boundaries.json', 1_400_000)])).toEqual([expect.stringContaining('region-boundaries.json (1400 KB)')]);
  });

  it('not a big file in a script loaded only where it is used, nor the small ones every page shares', () => {
    expect(dataThatMustNotShip([script('bustang', 'src/data/connections/bustang.json', 924_000), script('shared', 'shared/data/mcp-test-tally.json', 82_000), script('shared', 'shared/data/agency-page-slugs.json', 9_000)])).toEqual([]);
  });
});
