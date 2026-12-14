// CIV-5466 (Strategy's logging review, CIV-5454 item 9): a data load the visitor saw fail is counted in Sentry by stage
// (index, data, tiles), once per stage per visit, tagged with the stage and never an address.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }));
vi.mock('../sentryClient', () => sdk);
import { loadErrorReports, reportLoadFailure, resetErrorReports } from '../errorReports';

describe('load failures reach Sentry by stage (CIV-5466)', () => {
  afterEach(() => { resetErrorReports(); vi.unstubAllEnvs(); sdk.init.mockClear(); sdk.captureException.mockClear(); });

  it('sends one tagged report per stage per visit, held until the SDK arrives', async () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_SENTRY_DSN', 'https://key@o1.ingest.sentry.io/1');
    loadErrorReports();
    reportLoadFailure('tiles');
    reportLoadFailure('tiles');
    reportLoadFailure('data', 'Map');
    await vi.waitFor(() => expect(sdk.init).toHaveBeenCalledTimes(1));
    reportLoadFailure('index');
    reportLoadFailure('data');
    expect(sdk.captureException.mock.calls.map(c => c[1])).toEqual([
      { tags: { load: 'tiles' } }, { tags: { view: 'Map', load: 'data' } }, { tags: { load: 'index' } },
    ]);
    expect(sdk.captureException.mock.calls.every(c => (c[0] as Error).name === 'LoadFailure' && !/https?:/.test((c[0] as Error).message))).toBe(true);
  });

  it('is a no-op where error reports are off', () => {
    reportLoadFailure('tiles');
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it('the agency list, agency route files and map tiles each report their stage', () => {
    expect(readFileSync('src/hooks/useAgencies.ts', 'utf8')).toContain("reportLoadFailure('index')");
    expect(readFileSync('src/lib/agencyGeo.ts', 'utf8')).toContain("reportLoadFailure('data')");
    expect(readFileSync('src/lib/pmtilesRetrySource.ts', 'utf8')).toContain("reportLoadFailure('tiles')");
  });
});
