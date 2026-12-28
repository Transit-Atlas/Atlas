import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { configCenter } from '../../../pipeline/agencyIdentity';
import { weeklyAccuracyMarkdown, type WeeklyAccuracyInput } from '../../../pipeline/feedAccuracy';
import { agencyPlace } from '../agencyPlace';

// CIV-7838: a refused read was listed as an agency with no stops, so the weekly list passed over it without a word.
describe('the weekly check of where each agency is (CIV-7838)', () => {
  const center = configCenter([43.7, -79.4]);
  const stops = '{"a":{"name":"A","lat":43.7,"lon":-79.4}}';

  it('says an agency has no stops only when no file is there', async () => {
    expect(await agencyPlace('x', center, ['live', 'atlas'], async () => null)).toEqual({ nearestKm: null, insideExtent: false, wrongPlace: null });
    const asked: string[] = [];
    const place = await agencyPlace('x', center, ['live', 'atlas'], async key => { asked.push(key); return key.startsWith('atlas/') ? stops : null; });
    expect(place.placeUnchecked).toBeUndefined();
    expect(place.nearestKm).toBeCloseTo(0);
    expect(asked).toEqual(['live/x-stops.json', 'atlas/x-stops.json']);
  });

  it('names an agency whose read was refused, on the weekly list too', async () => {
    const place = await agencyPlace('x', center, ['live', 'atlas'], async () => { throw new Error('Access Denied'); });
    expect(place).toMatchObject({ nearestKm: null, placeUnchecked: 'Access Denied' });
    const input = { today: '2026-12-28', names: {}, holds: [], expired: [], tripWarnings: {}, validator: {}, identity: [{ slug: 'x', hidden: false, ...place }], expiredSources: [], reportedProblems: null } as WeeklyAccuracyInput;
    expect(weeklyAccuracyMarkdown(input)).toContain("- `x`: not checked, its live files couldn't be read (Access Denied)");
  });

  it('runs with keys that can only read', () => {
    const yml = readFileSync('.github/workflows/feed-accuracy-weekly.yml', 'utf8');
    expect(yml).toContain('secrets.R2_RO_ACCESS_KEY_ID');
    expect(yml).not.toContain('secrets.R2_ACCESS_KEY_ID');
  });
});
