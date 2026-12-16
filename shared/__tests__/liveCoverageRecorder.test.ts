import { describe, expect, it } from 'vitest';
import { LIVE_ARCHIVE_SLUGS } from '../liveAccess';
import { liveCoverage, routeIsRecorded } from '../liveCoverage';

// #1801: agencies only on the cloud recorder (YRT Viva, DRT 9XX, Brampton 5XX) are recorded, not "not recorded".
describe('cloud-recorder-only agencies count as recorded', () => {
  it('lists YRT, DRT and Brampton among the agencies Live records', () => {
    for (const slug of ['yrt', 'drt', 'brampton']) expect(LIVE_ARCHIVE_SLUGS).toContain(slug);
  });
  it('gives TTC every route, as its weekly analysis covers every route (CIV-6088)', () => {
    const c = liveCoverage('ttc', new Map(), '2026-12-15');
    expect(c.routes).toBe('every route');
    expect(routeIsRecorded('ttc', ['86'])).toBe(true);
  });
  it('gives YRT its recorder feeds and Viva routes', () => {
    const c = liveCoverage('yrt', new Map(), '2026-11-24');
    expect(c.feeds).toEqual(['vehicle positions', 'trip updates']);
    expect(routeIsRecorded('yrt', ['601'])).toBe(true);
    expect(routeIsRecorded('yrt', ['1'])).toBe(false);
  });
});

// CIV-4071 (Ryan, 2026-12-04): Spokane is recorded privately until STA agrees; nothing public lists or answers for it.
describe('a privately recorded agency stays off every public list', () => {
  it('is recorded by the cloud recorder but never listed, served or counted as recorded', async () => {
    const { RECORDER_SLUGS, RECORDING_SLUGS, isRecordingNow, liveFeedStatus } = await import('../liveAccess');
    const { liveCloudServes, liveCloudServesVehicles } = await import('../liveAccess');
    const { PRODUCT_FOCUS } = await import('../rules/focus');
    const { agencyShows } = await import('../agencyShows');
    const privatelyRecorded = RECORDER_SLUGS.filter(s => !agencyShows(s, 'liveAnalysis', 'public'));
    expect(privatelyRecorded).toContain('spokane');
    for (const slug of privatelyRecorded) {
      expect(RECORDER_SLUGS).toContain(slug);
      expect(RECORDING_SLUGS).not.toContain(slug);
      expect(LIVE_ARCHIVE_SLUGS).not.toContain(slug);
      expect(PRODUCT_FOCUS.live).not.toContain(slug);
      expect(isRecordingNow(slug)).toBe(false);
      expect(liveFeedStatus(slug)).toEqual({ status: 'not archived' });
      expect(routeIsRecorded(slug, ['1', '4', '9'])).toBe(false);
      expect(liveCloudServes(slug)).toBe(false);
      expect(liveCloudServesVehicles(slug)).toBe(false);
    }
  });
});
