import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { readHistoryListedSlugs } from '../refresh/historyListed.js';

// CIV-5984: 131 of WMATA's 134 current routes were missing from History, because the refresh wrote only old-style saves and a
// route with a single one is not published. The refresh now writes the sidecar too, for agencies already in History.
describe('the refresh writes History sidecars for agencies in History (CIV-5984)', () => {
  it('reads the agencies from the published History file', async () => {
    const read = vi.fn(async () => JSON.stringify([{ slug: 'wmata', routes: [] }, { slug: 'grt', routes: [] }]));
    const listed = await readHistoryListedSlugs(read);
    expect(read).toHaveBeenCalledWith('atlas/history-config.json');
    expect(listed.has('wmata')).toBe(true);
    expect(listed.has('abqride')).toBe(false);
  });

  it('a missing, empty or broken file lists none and warns, so no new agency slips into History', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const body of [null, '[]', '{', '{}']) expect((await readHistoryListedSlugs(async () => body)).size).toBe(0);
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });

  it('the refresh step runs with History v2 on and refreshAgency checks the list', () => {
    const yml = readFileSync(new URL('../../.github/workflows/refresh-feeds.yml', import.meta.url), 'utf8');
    const step = yml.split('\n      - name: ').find(s => s.startsWith('Refresh agency feeds'))!;
    expect(step).toContain("ATLAS_HISTORY_V2: '1'");
    const src = readFileSync(new URL('../refresh/refreshAgency.ts', import.meta.url), 'utf8');
    expect(src).toContain('historyV2Enabled(process.env.ATLAS_HISTORY_V2) && await isHistoryListed(agency.slug)');
  });
});
