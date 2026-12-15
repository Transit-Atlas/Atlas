// CIV-5884 (Ryan, 2026-12-14: "That is the goal with all these docs pages/analytics pages - they auto-updated without us
// needing to manually do anything"): History's agency list is rebuilt from the published history-config.json by the site's
// own build (every push and the daily deploy), never rebuilt and committed by hand.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { publishedHistoryOptions } from '../build/build-history-agency-list';
import { HISTORY_AGENCY_LIST_PATH } from '../../pipeline/historyAgencyList';
import { existsSync } from 'node:fs';

describe('History\'s agency list comes from the published file at build time (CIV-5884)', () => {
  it('the deploy build and the local build run it before vite, keeping the committed list only when R2 cannot be read', () => {
    const scripts = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts;
    expect(scripts['build:vercel']).toMatch(/^npm run build:history-agencies -- --build && vite build/);
    expect(scripts.prebuild).toContain('npm run build:history-agencies -- --build');
    expect(JSON.parse(readFileSync('vercel.json', 'utf8')).buildCommand).toBe('npm run build:vercel');
    const script = readFileSync('scripts/build/build-history-agency-list.ts', 'utf8');
    expect(script).toContain('/atlas/history-config.json');
    expect(script).toMatch(/if \(!build\) throw err;/);
  });

  it('builds by the rule the published file was built with, read from the data (the site build has no ATLAS_HISTORY_V2)', () => {
    expect(publishedHistoryOptions([{ routes: [{ snapshots: [{ v2: { refDate: '20250901' } }] }] }])).toEqual({ realYearsOnly: true });
    expect(publishedHistoryOptions([{ routes: [{ snapshots: [{ v2: true }] }] }])).toEqual({ realYearsOnly: true });
    expect(publishedHistoryOptions([{ routes: [{ snapshots: [{}] }] }])).toEqual({ realYearsOnly: false });
  });

  it('nothing tells anyone to commit the list by hand any more', () => {
    expect(readFileSync('pipeline/build-history.ts', 'utf8')).not.toMatch(/history-agencies\.json[^\n]*commit it/);
    expect(readFileSync('.github/workflows/verify-history.yml', 'utf8')).not.toMatch(/to commit by hand/);
  });
  it('writes the committed seed in shared/data, wherever the writer lives (CIV-5855 moved it to pipeline/)', () => {
    expect(HISTORY_AGENCY_LIST_PATH.endsWith('/shared/data/history-agencies.json')).toBe(true);
    expect(existsSync(HISTORY_AGENCY_LIST_PATH)).toBe(true);
  });
});
