import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardModelFor } from '../../scripts/mcp/atlasData/cardLines';
import type { ShapeProperties } from '../../shared/cardTypes';

// CIV-4425 (Ryan, 2026-12-10, "1": "destination rows show only their own buses, never the shared stretch's figure"; "A row
// reading words or no regular service keeps them"). Card lines from the dry-run data (48579855209), as the card and the MCP build them.
const lines = (name: string, period: string) => {
  const rows = JSON.parse(readFileSync(resolve(__dirname, `fixtures/${name}.json`), 'utf8')) as ShapeProperties[];
  return JSON.stringify(cardModelFor({ rows } as never, period as never)).match(/- [^"\\]*/g) ?? [];
};

describe('a destination row reading its own buses keeps its words and never a shorter figure (CIV-4425)', () => {
  it('keeps words over a shorter own wait: B-Line 27 weekday evening reads "every 45 min until 9:11 PM", not "every 37 min"', () => {
    expect(lines('bline-27-weekday-4425', 'evening')).toContain('- to Staples Street Station Bay H: every 45 min until 9:11 PM');
  });

  it('keeps words over a longer own wait: BARTA 14 weekday morning reads "every 30 min until 8:16 AM", not "every 40 min"', () => {
    expect(lines('barta-14-weekday-4425', 'amPeak')).toContain('- to Main St. & Parkside Dr At State Hospital: every 30 min until 8:16 AM');
  });

  it('keeps its own trips and hours over a reading from elsewhere: NJ Transit 13T weekday midday, 2 trips at 11:54 AM and 12:54 PM (GTFS)', () => {
    expect(lines('njt-13-weekday-4425', 'midday')).toContain('- 13T · to Irvington Terminal via Clifton Commons: 2 trips from 11\u00a0AM\u2060–\u20601\u00a0PM');
  });
});
