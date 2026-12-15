/**
 * CIV-5673 (#2381): segment-delay's CSV reader split on every comma, so Burlington's stop "DOWNTOWN BURLINGTON, JOHN ST"
 * shifted every later field, and MBTA 354's trips got the wrong direction and shape. It reads through the Live scripts'
 * quote-aware reader now.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCsvByLine } from '../live/live-agency-summary';

describe('a quoted comma stays inside its field (CIV-5673)', () => {
  it('keeps every later field in its column', () => {
    const text = '﻿stop_id,stop_name,stop_lat,stop_lon\r\n795,"DOWNTOWN BURLINGTON, JOHN ST",43.32,-79.79\r\n796,"say ""hi"", then",43.33,-79.80\n';
    expect(readCsvByLine(text)).toEqual([
      { stop_id: '795', stop_name: 'DOWNTOWN BURLINGTON, JOHN ST', stop_lat: '43.32', stop_lon: '-79.79' },
      { stop_id: '796', stop_name: 'say "hi", then', stop_lat: '43.33', stop_lon: '-79.80' },
    ]);
  });
  it('drops rows through keep as it reads', () => {
    expect(readCsvByLine('a,b\n1,x\n2,y\n', r => r.a === '2')).toEqual([{ a: '2', b: 'y' }]);
  });
  it('keeps a quoted newline inside its field, and pads a short row (CIV-5850)', () => {
    expect(readCsvByLine('stop_id,stop_name,stop_lat\n1,"one\ntwo",43.3\n2,"say ""hi""",43.4\n3,short\n')).toEqual([
      { stop_id: '1', stop_name: 'one\ntwo', stop_lat: '43.3' },
      { stop_id: '2', stop_name: 'say "hi"', stop_lat: '43.4' },
      { stop_id: '3', stop_name: 'short', stop_lat: '' },
    ]);
  });
  it("segment-delay's readCsvFile reads through it, with no comma split of its own", () => {
    const src = readFileSync('scripts/live/segment-delay/setup.ts', 'utf8');
    expect(src).toContain("return readCsvByLine(readFileSync(path, 'utf8'), keep);");
    expect(src).not.toMatch(/lines\[i\]\.split\(','\)/);
  });
});
