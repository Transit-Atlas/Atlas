/**
 * CIV-7517: where two agencies' files hold the same route with the same trips, Atlas shows it once, under the agency that runs it, or under the one
 * whose file has all the trips if both do. The 138 between Sacramento and Davis: Sacramento RT's file has all of it, Yolobus's only some.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { historyFeedConfig } from '../historyFeedConfig';

const agency = (slug: string) => JSON.parse(readFileSync(join(import.meta.dirname, `../../config/agencies/${slug}.json`), 'utf8')) as { excludeRouteShortNames?: string[]; historyKeepsExcludedRoutes?: boolean };

describe('a route in two agencies\' files is shown under one of them (CIV-7517)', () => {
  it('the 138 is left out of Yolobus and stays under Sacramento RT', () => {
    expect(agency('yolobus').excludeRouteShortNames).toEqual(['138']);
    expect(agency('sacrt').excludeRouteShortNames ?? []).not.toContain('138');
  });
  it('History has it once too, under Sacramento RT', () => {
    expect(historyFeedConfig(agency('yolobus')).excludeRouteShortNames).toEqual(['138']);
  });
});
