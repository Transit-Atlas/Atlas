/**
 * Atlas-Internal#1812 (CIV-5353 b3, VN4): a standing 504 read as a stalled car; standing can mean a terminal, a hold
 * or out of service. Atlas-Internal#1793 (VN14): every label read as the Live map's own; the last stop passed is
 * from the recordings, the next stop is the vehicle card's own.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { routeNowVehicleNotes } from './liveNowTools';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { NOW_RECENT_MIN } from '../shared/liveNow';

const standing504 = { vehicle: '4439', lastStopPassed: 'King St W at Shaw St', nextStop: 'Queen St W at Brock Ave', standing: true };

describe('route_now passes on what standing and the two stops mean (#1812, #1793)', () => {
  it('a standing vehicle carries the terminal, hold or out of service note (#1812)', () => {
    expect(routeNowVehicleNotes([[standing504]]).standingNote).toBe(MCP_ANSWER_NOTES.standingVehicle(NOW_RECENT_MIN));
    expect(MCP_ANSWER_NOTES.standingVehicle(NOW_RECENT_MIN)).toMatch(/Standing can mean a terminal, a hold, or out of service/);
    expect(MCP_ANSWER_NOTES.standingVehicle(NOW_RECENT_MIN)).toMatch(/never read it as a stalled vehicle/);
  });
  it('a card stop beside the last stop passed carries the two sources (#1793)', () => {
    expect(routeNowVehicleNotes([[standing504]]).vehicleStopsNote).toBe(MCP_ANSWER_NOTES.vehicleStopSources);
    expect(MCP_ANSWER_NOTES.vehicleStopSources).toMatch(/comes from .*recordings over the last half hour/);
    expect(MCP_ANSWER_NOTES.vehicleStopSources).toMatch(/vehicle card shows/);
    expect(MCP_ANSWER_NOTES.vehicleStopSources).toMatch(/do not come from the same place/);
    expect(routeNowVehicleNotes([[{ atStop: 'Queen St W at Brock Ave' }]]).vehicleStopsNote).toBe(MCP_ANSWER_NOTES.vehicleStopSources);
  });
  it('a moving vehicle with no card stop carries neither note', () => {
    expect(routeNowVehicleNotes([[{ vehicle: '4400', lastStopPassed: 'King St W at Shaw St' }]])).toEqual({});
    expect(routeNowVehicleNotes([[]])).toEqual({});
  });
  it('route_now sends the notes from the vehicles it listed', () => {
    const src = readFileSync(new URL('./liveNowTools.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/\.\.\.routeNowVehicleNotes\(wheres\)/);
  });
});
