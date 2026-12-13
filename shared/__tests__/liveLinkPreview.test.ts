import { describe, expect, it } from 'vitest';
import { liveLinkPreview } from '../liveLinkPreview';
import type { AgencySummary } from '../liveAgency';

const summary = {
  weekly: { thisWeek: { dates: ['2026-10-08', '2026-10-14'], late: { share: 0.075 } } },
  routes: [{ route: '504', titleLabel: '504 King', lateShare: 0.087 }],
} as unknown as AgencySummary;

describe('liveLinkPreview', () => {
  it('uses the approved title and the Late tile and subtitle wording', () => {
    expect(liveLinkPreview('TTC', '504', summary)).toEqual({ title: 'Live Reports: 504 King | Atlas', description: '9% of trips left the end of the line more than 5½ min late · Week of Oct 8–14' });
    expect(liveLinkPreview('TTC', null, summary).description).toBe('8% of trips left the end of the line more than 5½ min late · Week of Oct 8–14');
  });
  it('names the agency by its own short name, never its address in capitals (CIV-1160)', () => {
    expect(liveLinkPreview('MiWay', null, null).title).toBe('Live: MiWay | Atlas');
  });
  it('falls back to the title alone without data', () => {
    expect(liveLinkPreview('TTC', '512', null)).toEqual({ title: 'Live Reports: TTC 512 | Atlas', description: '' });
  });
});

describe('lateHourLine', () => {
  it('reads "2 PM: 8 of 167 trips left the end of the line late"', async () => {
    const { lateHourLine, lateCount } = await import('../liveWording');
    expect(lateHourLine('2 PM', lateCount(8 / 167, 167), 167)).toBe('2 PM: 8 of 167 trips left the end of the line late');
  });
});
