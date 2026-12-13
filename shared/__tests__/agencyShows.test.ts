import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agencyShows, agencyShowsDefault, agencyShowsValue, showsWhereOfMode } from '../agencyShows';
import { LIVE_ARCHIVE_SLUGS, RECORDING_SLUGS, RECORDER_SLUGS, liveFeedStatus, isRecordingNow, liveCloudServes, liveCloudServesVehicles } from '../liveAccess';
import { routeIsRecorded } from '../liveCoverage';
import { LIVE_AGENCY_SLUGS } from '../livePollingConfig';
import { FOCUS_AGENCY_SLUGS } from '../rules/focus';
import { LIVE_AGENCIES } from '../rules/liveAgencies';
import main from './fixtures/publicLiveSets.json';

/**
 * CIV-4187: one setting per agency (config `shows`), one function that reads it. Three guards: (a) nothing outside the
 * function reads the raw field or its generated file and no Live visibility list is named by slug; (b) every public Live
 * output equals what main gave before the setting existed (the fixture, captured from main); (c) on the Mac, Spokane
 * shows on Live's map list and the dev MCP is unchanged for it.
 */

describe('agencyShows: the word and the tiers', () => {
  it('reads a missing setting as public, a one-word setting for every place, and an object per place with its default', () => {
    expect(agencyShowsValue('ttc', 'map')).toBe('public');
    expect(agencyShowsDefault('ttc')).toBe('public');
    expect(agencyShowsValue('spokane', 'map')).toBe('public');
    expect(agencyShowsValue('spokane', 'liveMap')).toBe('mac');
    expect(agencyShowsValue('spokane', 'liveAnalysis')).toBe('mac'); // CIV-4067: Mac only, for the demo
    expect(agencyShowsDefault('spokane')).toBe('public');
  });
  it('shows a word in its own tier and every more private one; nowhere never', () => {
    expect(agencyShows('spokane', 'liveMap', 'public')).toBe(false);
    expect(agencyShows('spokane', 'liveMap', 'preview')).toBe(false);
    expect(agencyShows('spokane', 'liveMap', 'mac')).toBe(true);
    expect(agencyShows('spokane', 'liveAnalysis', 'mac')).toBe(true);
    expect(agencyShows('spokane', 'liveAnalysis', 'preview')).toBe(false);
    for (const where of ['public', 'preview', 'mac'] as const) expect(agencyShows('ttc', 'liveMap', where)).toBe(true);
    // CIV-5308: DRT's Live map went public (Ryan, 2026-12-12: "YRT, Brampton, DRT are approved").
    expect(agencyShows('drt', 'liveMap', 'public')).toBe(true);
  });
  it('maps a build mode to where it runs', () => {
    expect([showsWhereOfMode('dev'), showsWhereOfMode('preview'), showsWhereOfMode('beta'), showsWhereOfMode('public')]).toEqual(['mac', 'preview', 'preview', 'public']);
  });
});

// ---- (a) one reader ----
const ROOTS = ['shared', 'mcp', 'scripts', 'local-api', 'workers', 'src', 'api', 'pipeline'];
const GENERATOR_FILES = new Set(['shared/agencyShows.ts', 'scripts/agencyIndexGeneration.ts', 'scripts/build-agency-index.ts', 'scripts/audit/check-agency-index-drift.ts', 'scripts/audit/agencyExceptions.ts', 'shared/__tests__/agencyShows.test.ts', 'scripts/__tests__/mcpRedistribution.test.ts']); // the last mocks the generated file to give a fixture agency a "mac" MCP word
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}
const FILES = ROOTS.flatMap(r => sources(r));

describe('(a) nothing reads the setting but agencyShows', () => {
  it('only the generator reads the generated file or the raw config field', () => {
    for (const f of FILES.filter(f => !GENERATOR_FILES.has(f))) {
      const code = readFileSync(f, 'utf8');
      expect(code, f).not.toContain('agency-shows.json');
      expect(code, f).not.toMatch(/\b(agency|config|entry)\.shows\b/);
    }
  });
  it('no list of agency slugs decides what the MCP shows (CIV-4187)', () => {
    // The old list is gone: the MCP's visibility is the `mcp` and `liveAnalysis` settings, read through agencyShows.
    for (const f of FILES.filter(f => f !== 'shared/__tests__/agencyShows.test.ts')) {
      const code = readFileSync(f, 'utf8');
      expect(code, f).not.toMatch(/\bNO_REDISTRIBUTION\b/);
    }
    const reasons = readFileSync('shared/rules/redistribution.ts', 'utf8');
    expect(reasons).not.toMatch(/slug === |\.includes\(slug\)|new Set\(/);
  });
  it('no Live visibility flag or list by slug is left', () => {
    for (const f of FILES.filter(f => f !== 'shared/__tests__/agencyShows.test.ts')) {
      const code = readFileSync(f, 'utf8');
      expect(code, f).not.toMatch(/\b(LIVE_PRIVATE_SLUGS|isLivePrivate|RECORDER_ANALYSIS_ONLY_SLUGS)\b/);
    }
    // The recorder table lists only the agencies: no per-agency flags in it.
    expect(Object.values(LIVE_AGENCIES).every(row => Object.keys(row).length === 0)).toBe(true);
  });
});

// ---- (b) public outputs unchanged ----
describe('(b) every public Live output equals main\'s', () => {
  it('lists and answers, read as the public (the default)', () => {
    expect([...LIVE_ARCHIVE_SLUGS]).toEqual(main.LIVE_ARCHIVE_SLUGS);
    expect([...RECORDING_SLUGS]).toEqual(main.RECORDING_SLUGS);
    expect([...RECORDER_SLUGS]).toEqual(main.RECORDER_SLUGS);
    expect([...LIVE_AGENCY_SLUGS]).toEqual(main.LIVE_AGENCY_SLUGS);
    expect([...FOCUS_AGENCY_SLUGS]).toEqual(main.FOCUS_AGENCY_SLUGS);
    const sorted = (l: readonly string[]) => [...l].sort();
    expect(sorted(RECORDER_SLUGS.filter(liveCloudServes))).toEqual(sorted(main.cloudServes));
    expect(sorted(RECORDER_SLUGS.filter(liveCloudServesVehicles))).toEqual(sorted(main.cloudServesVehicles));
  });
  it('each agency: recording state and recorded routes', () => {
    const slugs = [...new Set([...Object.keys(main.recordedStatus), ...RECORDER_SLUGS])];
    for (const s of slugs) {
      const want = (main.recordedStatus as Record<string, string>)[s] ?? 'not archived';
      expect(liveFeedStatus(s).status, s).toBe(want);
      expect(isRecordingNow(s), s).toBe(want === 'recording');
      expect(routeIsRecorded(s, ['1', '4', '9', '504', '601', '5829']), s).toBe(main.routeRecorded.includes(s));
    }
  });
  it('Spokane is in none of the public lists', () => {
    for (const list of [LIVE_ARCHIVE_SLUGS, RECORDING_SLUGS, LIVE_AGENCY_SLUGS, FOCUS_AGENCY_SLUGS]) expect(list).not.toContain('spokane');
    expect(liveCloudServes('spokane')).toBe(false);
  });
});

// ---- (c) on the Mac ----
describe('(c) the Mac build', () => {
  afterEach(() => { vi.resetModules(); });
  it('shows Spokane on Live\'s map and adds only Spokane to the Mac\'s Live lists (CIV-4067)', async () => {
    vi.resetModules();
    await import('../agencyShowsMac');
    const shows = await import('../agencyShows');
    expect(shows.showsWhere()).toBe('mac');
    expect(shows.agencyShows('spokane', 'liveMap')).toBe(true);
    const cov = await import('../liveCoverage');
    const feeds = await import('../liveAccess');
    expect([...feeds.LIVE_ARCHIVE_SLUGS].sort()).toEqual([...main.LIVE_ARCHIVE_SLUGS, 'spokane'].sort());
    expect([...feeds.RECORDING_SLUGS].sort()).toEqual([...main.RECORDING_SLUGS, 'spokane'].sort());
    // CIV-4067: Live analysis is "mac", so the Mac build lists Spokane as recorded; the public cloud reader below still refuses it.
    expect(feeds.liveFeedStatus('spokane')).toEqual({ status: 'recording' });
    expect(cov.routeIsRecorded('spokane', ['1', '4', '9'])).toBe(true);
    // The public cloud reader asks as "public" whatever runs it.
    expect((await import('../liveAccess')).liveCloudServes('spokane')).toBe(false);
  });
});
