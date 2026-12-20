import { describe, expect, it } from 'vitest';
import { usageDay } from '../mcpTesters';

// CIV-6162: the MCP usage chart's day comes from the shared clock (localDate), still in Toronto time.
describe('usageDay (CIV-6162)', () => {
  it('the MCP usage day still reads Toronto days across midnight UTC', () => {
    expect(usageDay('2026-11-22T04:59:00.000Z')).toBe('2026-11-21');
    expect(usageDay('2026-11-22T05:00:00.000Z')).toBe('2026-11-22');
    expect(usageDay(new Date('2026-07-01T03:59:00.000Z'))).toBe('2026-06-30');
  });
});
