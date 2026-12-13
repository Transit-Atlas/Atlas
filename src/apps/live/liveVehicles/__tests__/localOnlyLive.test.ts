/**
 * CIV-4187 (Ryan picked "1": "Show Spokane in Live on your local build only, public site unchanged"): an agency whose
 * `liveMap` setting says "mac" joins the Live map only on the Mac's dev build with Live on; the preview and public builds
 * (and a dev build with Live off) leave it off every list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RECORDER_SLUGS, liveCloudServes, LIVE_ARCHIVE_SLUGS } from '../../../../../shared/liveAccess';
import { LIVE_AGENCY_SLUGS } from '../../../../../shared/livePollingConfig';
import { agencyShows } from '../../../../../shared/agencyShows';

// The recorder's agencies the Live map list doesn't carry but "mac" shows: the ones a dev build adds.
const MAC_ONLY = RECORDER_SLUGS.filter(s => !LIVE_AGENCY_SLUGS.includes(s) && agencyShows(s, 'liveMap', 'mac') && !agencyShows(s, 'liveMap', 'public'));

// The flags read import.meta.env their own way (shared/rules/flags.ts), so the build's mode and Live switch are set here.
async function load(mode: 'public' | 'preview' | 'beta' | 'dev', live: boolean) {
  vi.resetModules();
  vi.doMock('../../../../../shared/rules/flags', () => ({ ATLAS_MODE: mode, LIVE_ENABLED: live }));
  return import('../constants');
}

afterEach(() => { vi.doUnmock('../../../../../shared/rules/flags'); vi.resetModules(); });

describe('local-only Live agencies (CIV-4187)', () => {
  it('has a "mac" agency to test with', () => {
    expect(MAC_ONLY).toContain('spokane');
  });

  it('public and preview builds (Live on or off): none on the map', async () => {
    for (const mode of ['public', 'preview', 'beta'] as const) {
      for (const live of [true, false]) {
        const m = await load(mode, live);
        expect(m.LOCAL_ONLY_LIVE_SLUGS, `${mode} ${live}`).toEqual([]);
        for (const slug of MAC_ONLY) expect(m.ELIGIBLE_SLUGS.has(slug), slug).toBe(false);
      }
    }
  });

  it('dev build with Live off: none on the map', async () => {
    const m = await load('dev', false);
    expect(m.LOCAL_ONLY_LIVE_SLUGS).toEqual([]);
  });

  it('dev build with Live on: the "mac" agencies join the map, nothing else changes', async () => {
    const m = await load('dev', true);
    for (const slug of MAC_ONLY) expect(m.ELIGIBLE_SLUGS.has(slug), slug).toBe(true);
    expect([...m.ELIGIBLE_SLUGS]).toEqual([...LIVE_AGENCY_SLUGS, ...MAC_ONLY]);
  });

  it('every public list still leaves them out', () => {
    for (const slug of MAC_ONLY) {
      expect(LIVE_AGENCY_SLUGS, slug).not.toContain(slug);
      expect(LIVE_ARCHIVE_SLUGS, slug).not.toContain(slug);
      expect(liveCloudServes(slug), slug).toBe(false);
    }
  });
});
