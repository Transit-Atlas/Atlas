/**
 * CIV-5378 (Atlas-Internal#1651): no tool gave an agency's time zone or UTC offset, so models named BC "Pacific" time from
 * memory. list_agencies rows now carry the agency's own zone (config's agency_timezone) and its offset at the server's now.
 */
import '../src/test/savedReads';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { timeZoneText } from './nowClock';

const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const JAN = Date.UTC(2027, 0, 15, 17), JUL = Date.UTC(2026, 6, 15, 17);

afterEach(() => { delete process.env.ATLAS_MCP_NOW_AT; });

describe('agency time zone with its UTC offset (CIV-5378)', () => {
  it('reads the offset from the zone database at the given moment', () => {
    expect(timeZoneText('America/Toronto', JAN)).toBe('America/Toronto, UTC-5 now');
    expect(timeZoneText('America/Toronto', JUL)).toBe('America/Toronto, UTC-4 now');
    expect(timeZoneText('Asia/Kolkata', JAN)).toBe('Asia/Kolkata, UTC+5:30 now');
    expect(timeZoneText('Etc/UTC', JAN)).toBe('Etc/UTC, UTC+0 now');
    expect(timeZoneText(null, JAN)).toBe('');
  });

  it('list_agencies gives each agency\'s zone and offset, with a note not to use memory', async () => {
    process.env.ATLAS_MCP_NOW_AT = String(JAN / 1000);
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture: [] } }));
    const { handlers } = await import('./tools');
    const res = await handlers.list_agencies({ query: 'Fixture' }) as { agencies: string[]; columns: string; timeZoneNote: string };
    expect(res.agencies).toEqual(['Fixture Transit | Ontario | 2027-12-31 | America/Toronto, UTC-5 now']);
    expect(res.columns).toBe('name | region | schedule valid through | time zone (UTC offset now)');
    expect(res.timeZoneNote).toContain('never name a zone or offset from memory');
  });
});
