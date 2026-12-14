/**
 * CIV-5431: OnDemandHoursText and OnDemandHoursRows share their opening (hoursOrWording) instead of repeating it. Their
 * markup is byte for byte what it was: the fixture is the old components' renderToStaticMarkup for each case.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { OnDemandHoursRows, OnDemandHoursText } from '../agencyCard/onDemandHours';
import fixture from './onDemandHours-5431.fixture.json';

type HoursProps = Parameters<typeof OnDemandHoursRows>[0];
const { cases, out } = fixture as unknown as { cases: Record<string, HoursProps>; out: Record<string, string> };

describe('the on-demand hours views render as before (CIV-5431)', () => {
  for (const [name, props] of Object.entries(cases)) {
    it(`rows: ${name}`, () => expect(renderToStaticMarkup(<OnDemandHoursRows {...props} />)).toBe(out[`rows|${name}`]));
    it(`text: ${name}`, () => expect(renderToStaticMarkup(<OnDemandHoursText {...props} />)).toBe(out[`text|${name}`]));
  }
});
