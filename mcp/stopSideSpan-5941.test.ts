import { describe, expect, it } from 'vitest';
import { allRoutesReading } from './tripData';
import { serviceClock } from './atlasData/serviceSpan';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-5941 (Atlas-Internal#1744): stop_frequency's rows gave only parts of the day, so MiWay 70, 71 and 108 at Kipling
// (whose trips end there after the morning) read as "morning only" with no hours at all.
describe('stop_frequency states each side\'s first and last departure (CIV-5941)', () => {
  const side = { towards: ['Meadowvale'], starts: [370, 395, 420, 570] }; // 6:10 AM to 9:30 AM
  const late = { towards: ['Downtown'], starts: [300, 900, 1500] }; // 5 AM to 1 AM after midnight

  it('gives the first and last departure, in both readings', () => {
    for (const reading of [allRoutesReading([side, late]), allRoutesReading([side, late], true, true)]) {
      expect(reading.stops[0]).toMatchObject({ firstDeparture: serviceClock(370), lastDeparture: serviceClock(570) });
      expect(reading.stops[1]).toMatchObject({ firstDeparture: serviceClock(300), lastDeparture: serviceClock(1500) });
    }
    expect(serviceClock(1500)).toMatch(/after midnight/);
  });

  it('says these are departures from this stop, not the route\'s own hours', () => {
    for (const reading of [allRoutesReading([side]), allRoutesReading([side], true, true)]) expect(reading.rule).toContain(MCP_ANSWER_NOTES.stopSideSpan);
    expect(MCP_ANSWER_NOTES.stopSideSpan).toMatch(/route_frequency/);
  });

  it('a side with no departures states no hours', () => {
    expect(allRoutesReading([{ towards: [], starts: [] }]).stops[0]).not.toHaveProperty('firstDeparture');
  });
});
