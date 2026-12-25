/**
 * CIV-6143: a note every zone in an on-demand answer carries alike is given once, at the top; a note only some zones carry
 * stays on those zones. King County Metro's holiday note was on each of its 7 entries; Edmonton's Wellington Bridge note
 * and last day are on 2 of its zones only.
 */
import { describe, expect, it } from 'vitest';
import { groupedZones } from './onDemandTools';

const holiday = 'No service on New Year’s Day, Memorial Day, Independence Day, Labor Day, Thanksgiving Day and Christmas Day.';
const zone = (name: string, extra: Record<string, unknown> = {}) =>
  ({ zone: name, service: 'Flex', serviceHours: [`Mon–Fri ${name}`], pickup: 'Virtual stops.', tripRules: 'Anywhere in the area.', ...extra });

describe('on-demand zone notes, once where shared (CIV-6143)', () => {
  it('a note on every zone is given once at the top, with the fields that go with it', () => {
    const lastDay = { lastDay: '2026-12-31', lastDayNote: 'Runs until December 31, 2026.' };
    const out = groupedZones(['A', 'B', 'C'].map(n => zone(n, { hoursNote: holiday, hoursNoteNote: 'explainer', ...lastDay })));
    expect(out).toMatchObject({ hoursNote: holiday, hoursNoteNote: 'explainer', ...lastDay });
    for (const z of out.zones) for (const k of ['hoursNote', 'hoursNoteNote', 'lastDay', 'lastDayNote']) expect(z).not.toHaveProperty(k);
    expect(out.zones).toHaveLength(3);
    expect(out.zones[0]).toEqual({ zone: 'A', serviceHours: ['Mon–Fri A'] });
  });

  it('a note on some zones only stays on those zones, and none goes to the top', () => {
    const bridge = { hoursNote: 'Temporary service while the bridge is replaced.', lastDay: '2026-12-31', lastDayNote: 'Runs until December 31, 2026.' };
    const out = groupedZones([zone('A', bridge), zone('B'), zone('C', bridge)]);
    for (const k of ['hoursNote', 'lastDay', 'lastDayNote']) expect(out).not.toHaveProperty(k);
    expect(out.zones.filter(z => 'hoursNote' in z && 'lastDayNote' in z).map(z => z.zone)).toEqual(['A', 'C']);
    expect(out.zones.find(z => z.zone === 'B')).not.toHaveProperty('hoursNote');
  });

  it('different notes on each zone stay on each zone; one zone keeps its own', () => {
    const out = groupedZones([zone('A', { hoursNote: 'one' }), zone('B', { hoursNote: 'two' })]);
    expect(out).not.toHaveProperty('hoursNote');
    expect(out.zones.map(z => z.hoursNote)).toEqual(['one', 'two']);
    expect(groupedZones([zone('A', { hoursNote: 'one' })]).zones[0]).toHaveProperty('hoursNote', 'one');
  });

  // Part 2: King County Metro's pickup and trip rules were on each of its 7 entries too.
  it('a zone fact on every zone is given once at the top; one that differs stays on each zone', () => {
    const out = groupedZones([zone('A'), zone('B', { tripRules: 'Hub only.' }), zone('C')]);
    expect(out).toMatchObject({ service: 'Flex', pickup: 'Virtual stops.' });
    expect(out).not.toHaveProperty('tripRules');
    expect(out).not.toHaveProperty('serviceHours');
    expect(out.zones.map(z => z.tripRules)).toEqual(['Anywhere in the area.', 'Hub only.', 'Anywhere in the area.']);
    for (const z of out.zones) { expect(z).not.toHaveProperty('pickup'); expect(z).not.toHaveProperty('service'); expect(z).toHaveProperty('serviceHours'); }
  });
});
