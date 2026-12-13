import { describe, expect, it } from 'vitest';
import { nowSourceText } from './liveNowTools';
import { livePaceSec } from '../shared/rules/live';

// CIV-5437 (Atlas-Internal#1690): route_now said "one reading a minute" for every agency; SF is read every 90 s and the TTC
// every 30 s. The pace comes from the recorder's own per-agency setting.
describe("route_now's source names each agency's reading pace (CIV-5437)", () => {
  it('reads the pace from the shared setting', () => {
    for (const slug of ['ttc', 'hamilton', 'sfmta', 'someNewCity']) {
      const sec = livePaceSec(slug);
      const words = sec === 60 ? 'every minute' : sec % 60 === 0 ? `every ${sec / 60} minutes` : `every ${sec} seconds`;
      expect(nowSourceText(slug)).toContain(`one reading ${words},`);
    }
  });
  it('never says "one reading a minute" for an agency read at another pace', () => {
    expect(livePaceSec('ttc')).not.toBe(60);
    expect(nowSourceText('ttc')).not.toMatch(/a minute/);
  });
});
