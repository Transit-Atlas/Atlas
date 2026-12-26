import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// CIV-5836: the population study lives in Transit-Atlas/Atlas-Population and runs on a checkout of this repo. It reads these
// files and names by path, so nothing here would notice a rename. When one fails, change src/ there in the same sitting
// (and this list), or keep the old name.
const READS: Record<string, string[]> = {
  'pipeline/parseGtfs.ts': ['parseCsvRecords'],
  'pipeline/history-v2-fetch-pinned.ts': ['configZipSource', 'mdbDatasetsAsArchive', 'mdbFeedIdsOf', 'pickMdbSourceAcross', 'pickZipSource', 'zipServiceRange'],
  'pipeline/r2.ts': ['r2GetArchive', 'r2GetArchiveBuffer', 'r2ListArchive'],
  'shared/agencyShows.ts': ['agencyPreviewOnly', 'agencyShowsPublicly'],
  'shared/regionCountry.ts': ['regionsOfCountry'],
  'shared/routeFilterNormalize.ts': ['normalizeRouteFilterFeatures'],
  'shared/routeGroupKey.ts': ['routeGroupKey'],
  'shared/routeHeadwayFilter.ts': ['featurePassesHeadwayFilter', 'routePassesHeadwayFilter'],
  'shared/rules/days.ts': ['DAY_TYPES'],
  'shared/rules/frequency.ts': ['FREQUENT_MINUTES', 'PUBLIC_TIER_MAXES'],
  'shared/rules/limits.ts': ['EARTH_RADIUS_M'],
  'shared/rules/paths.ts': ['DEFAULT_R2_PUBLIC_URL'],
  'shared/rules/periods.ts': ['FREQUENT_SERVICE_WINDOW_END_MIN', 'FREQUENT_SERVICE_WINDOW_START_MIN', 'TIME_PERIODS'],
  'shared/stopRuns.ts': ['decodeStopRuns'],
};
const WHY = 'The population study in Transit-Atlas/Atlas-Population reads it: change src/ there too, or keep the old name (CIV-5836)';

describe('what the population study in Atlas-Population reads from Atlas (CIV-5836)', () => {
  it.each(Object.entries(READS))('%s still has the names it reads', async (file, names) => {
    expect(existsSync(file), `${file} is gone. ${WHY}`).toBe(true);
    const found = await import(/* @vite-ignore */ pathToFileURL(resolve(file)).href) as Record<string, unknown>;
    expect(names.filter(name => found[name] === undefined), `${file} no longer exports these. ${WHY}`).toEqual([]);
  });

  it('the coverage table still has the window and walk it reads', () => {
    const table = JSON.parse(readFileSync('shared/data/frequent-coverage-metros.json', 'utf8')) as { windows?: { key: string }[]; source?: { walkMinutes?: number } };
    expect(table.windows?.map(w => w.key), WHY).toContain('frequentServiceWindow');
    expect(table.source?.walkMinutes, WHY).toEqual(expect.any(Number));
  });

  it('the commands its workflows run are still here', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    expect(scripts['build:agency-index'], WHY).toBeTruthy();
    expect(existsSync('pipeline/process-gtfs.ts'), WHY).toBe(true);
  });
});
