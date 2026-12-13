/**
 * CIV-5258 (Atlas-Internal#1615): Live's TTC stops by the map's stop IDs. The surface timetable's stop_code is the map's
 * stop_id (its 9493 is the map's 2174); an agency whose Live timetable is the map's own feed keeps stop_id.
 */
import { describe, expect, it } from 'vitest';
import { mapStopIdOf, withScheduleStopNames } from '../liveStopIds';
import { speedNetworkFile, type SpeedFile } from '../liveSpeed';

describe('Live stops by the map stop ID (CIV-5258)', () => {
  it('takes stop_code where the Live timetable keys stops apart from the map, else stop_id', () => {
    const mccaul = { stop_id: '9493', stop_code: '2174' };
    expect(mapStopIdOf(mccaul, true)).toBe('2174');
    expect(mapStopIdOf(mccaul, false)).toBe('9493');
    expect(mapStopIdOf({ stop_id: '9493', stop_code: ' ' }, true)).toBe('9493');
    expect(mapStopIdOf({ stop_id: '9493' }, true)).toBe('9493');
  });

  it('names every stop as the schedule does, at any depth, and keeps a name the schedule lacks', () => {
    const names = new Map([['2174', 'Dundas St West at Mccaul St'], ['11127', 'Dundas St West at Yonge St - TMU Station']]);
    const file = { lateStops: [{ stopId: '2174', name: 'DUNDAS ST WEST AT MCCAUL ST', lateShare: 0.2 }],
      bunching: { formsAt: { fromStopId: '11127', fromName: 'Dundas St West at Yonge St - Dundas Station', toStopId: '999', toName: 'Kept' } } };
    const out = withScheduleStopNames(file, id => names.get(id));
    expect(out.lateStops[0]).toEqual({ stopId: '2174', name: 'Dundas St West at Mccaul St', lateShare: 0.2 });
    expect(out.bunching.formsAt).toEqual({ fromStopId: '11127', fromName: 'Dundas St West at Yonge St - TMU Station', toStopId: '999', toName: 'Kept' });
    expect(file.lateStops[0].name).toBe('DUNDAS ST WEST AT MCCAUL ST');
  });

  it('the network Speed file keeps each route file\'s mark, so only files with the map\'s IDs are renamed', () => {
    const f = (route: string, onMap: boolean): SpeedFile => ({ schema: 1, agency: 'ttc', route, generatedAt: '', timeZone: 'America/Toronto', dates: ['2026-12-01'], directionLabels: {}, ...(onMap ? { stopIdsOnMap: true as const } : {}), stretches: [{ fromStopId: '1', toStopId: '2', fromName: 'a', toName: 'b', coordinates: [] } as never] });
    const net = speedNetworkFile('ttc', [f('505', true), f('504', false)]);
    expect(net.routes.map(r => [r.route, r.stopIdsOnMap ?? false])).toEqual([['504', false], ['505', true]]);
  });
});
