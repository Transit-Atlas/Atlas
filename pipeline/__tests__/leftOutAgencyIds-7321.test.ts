import { describe, expect, it } from 'vitest';
import { agencyIdChanges, unnamedAgencyRoutes } from '../leftOutAgencyIds.js';

const agencies = [{ agency_id: '103' }, { agency_id: '111' }, { agency_id: '124' }];
const routes = (counts: Record<string, number>) => Object.entries(counts).flatMap(([agency_id, n]) => Array.from({ length: n }, () => ({ agency_id })));
// Breckenridge (Atlas-Internal#2302): 111 and 124 are listed with no routes in the fall, then have 3 and 1 in the winter.
const fall = unnamedAgencyRoutes({ agencies, routes: routes({ 103: 6 }) }, '103');
const winter = unnamedAgencyRoutes({ agencies, routes: routes({ 103: 6, 111: 3, 124: 1 }) }, '103');

describe('agency ids a config leaves out (CIV-7321)', () => {
  it("flags Breckenridge's winter feed after its fall one", () => {
    expect(agencyIdChanges(winter, fall)).toEqual(['agency id 111 went from 0 routes to 3', 'agency id 124 went from 0 routes to 1']);
  });
  it('says nothing when nothing changed, or when an id loses routes', () => {
    expect(agencyIdChanges(winter, winter)).toEqual([]);
    expect(agencyIdChanges(fall, winter)).toEqual([]);
  });
  it('flags an id the config does not name, once', () => {
    expect(agencyIdChanges(fall, {})).toHaveLength(2);
  });
  it('reads nothing with no filter, or with one agency that has no id', () => {
    expect(unnamedAgencyRoutes({ agencies, routes: [] }, undefined)).toEqual({});
    expect(unnamedAgencyRoutes({ agencies: [{}], routes: [{}] }, '1')).toEqual({});
  });
});
