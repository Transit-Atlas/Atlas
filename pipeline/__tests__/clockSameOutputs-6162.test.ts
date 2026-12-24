import { describe, expect, it } from 'vitest';
import { localOffsetName } from '../../shared/liveAgencyConfig';
import { pipelineRunDateYmd } from '../pipelineTimeZone';
import { timeZoneText } from '../../mcp/nowClock';

// CIV-6162: the pipeline's run date and the MCP's zone line now read the shared clock. Each gives what its own formatter
// gave, at midnight in the zone and across both clock changes.
const oldRunDate = (now: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)!.value;
  return `${get('year')}${get('month')}${get('day')}`;
};
const oldOffset = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(new Date(ms)).find(p => p.type === 'timeZoneName')?.value ?? '';

const INSTANTS = [
  '2026-12-20T04:59:59Z', '2026-12-20T05:00:00Z', // Toronto midnight in winter
  '2026-07-01T03:59:59Z', '2026-07-01T04:00:00Z', // and in summer
  '2026-03-08T06:59:59Z', '2026-03-08T07:00:00Z', // spring forward
  '2026-11-01T05:59:59Z', '2026-11-01T06:00:00Z', // fall back
].map(s => new Date(s));

describe('same outputs through the shared clock (CIV-6162)', () => {
  it('the pipeline run date', () => {
    for (const d of INSTANTS) expect(pipelineRunDateYmd(d), d.toISOString()).toBe(oldRunDate(d));
    expect(pipelineRunDateYmd(new Date('2026-12-20T04:59:59Z'))).toBe('20261219');
  });
  it('the MCP zone line', () => {
    for (const d of INSTANTS) for (const tz of ['America/Toronto', 'America/Los_Angeles', 'Asia/Kolkata', 'UTC']) {
      expect(localOffsetName(d.getTime(), tz), `${tz} ${d.toISOString()}`).toBe(oldOffset(d.getTime(), tz));
    }
    expect(timeZoneText('America/Toronto', Date.parse('2026-03-08T07:00:00Z'))).toBe('America/Toronto, UTC-4 now');
    expect(timeZoneText('America/Toronto', Date.parse('2026-03-08T06:59:59Z'))).toBe('America/Toronto, UTC-5 now');
    expect(timeZoneText('Asia/Kolkata', Date.parse('2026-03-08T07:00:00Z'))).toBe('Asia/Kolkata, UTC+5:30 now');
    expect(timeZoneText('UTC', Date.parse('2026-03-08T07:00:00Z'))).toBe('UTC, UTC+0 now');
  });
});
