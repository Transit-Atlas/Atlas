import { describe, expect, it } from 'vitest';
import { buildChangelog } from '../changelog';
import { RELEASES as APP_RELEASES, visibleWhatsNew } from '../../../shared/whatsNew';
import type { WhatsNewRelease } from '../../../shared/whatsNew';

const RELEASES: WhatsNewRelease[] = [
  { version: '3.2.0', date: '2026-09-22', items: [{ text: 'Older thing.' }] },
  { version: '3.3.0', date: '2026-10-12', items: [{ text: 'New thing.' }] },
];

describe('buildChangelog', () => {
  it('lists one entry per version, newest first, with no map data lines', () => {
    const entries = buildChangelog(RELEASES);
    expect(entries.map(e => e.label)).toEqual(['Version 3.3', 'Version 3.2']);
    expect(entries.map(e => e.key)).toEqual(['app-3.3.0', 'app-3.2.0']);
    expect(entries.map(e => e.dateLabel)).toEqual(['Oct 12, 2026', 'Sep 22, 2026']);
  });

  it('has the real releases', () => {
    expect(buildChangelog(visibleWhatsNew(true)).length).toBe(APP_RELEASES.length);
  });
});
