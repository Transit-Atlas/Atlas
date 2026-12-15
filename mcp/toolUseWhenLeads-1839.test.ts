/**
 * Round b3 (Atlas-Internal#1839, #1826, #1818, #1820, #1824, #1836 OD4): speed, place, network-average, Flex and
 * "anything running now" questions went to the wrong tool or none. Apps pick tools by a description's first words
 * (CIV-5541), and these tools opened with what they return. Each now opens with when to call it.
 */
import { describe, expect, it } from 'vitest';
import { TOOLS } from './toolDefs';
import { USE_WHEN } from './toolUseWhen';
import { PUBLIC_TIER_MAXES } from '../shared/config';
import { headwayEveryList } from '../shared/headwayText';

const description = (name: string) => TOOLS.find(t => t.name === name)!.description;

describe('the tools b3 skipped open with when to use them', () => {
  it.each([
    ['route_speed', /how fast a route moves/],
    ['routes_near', /which routes serve a corner, street, station or place/],
    ['route_standards', /average or overall figure across all its routes/],
    ['on_demand_zones', /on-demand, flex, microtransit or dial-a-ride/],
    ['network_now', /whether anything is running on an agency right now, also call routes_at_frequency with period "now"/],
  ])('%s', (name, words) => {
    expect(description(name).startsWith(USE_WHEN[name])).toBe(true);
    expect(USE_WHEN[name]).toMatch(/^Use this when someone asks /);
    expect(USE_WHEN[name]).toMatch(words);
  });
  it('route_standards names the map\'s bars from the shared tier list', () => {
    expect(USE_WHEN.route_standards).toContain(headwayEveryList(PUBLIC_TIER_MAXES, 'comma'));
  });
});
