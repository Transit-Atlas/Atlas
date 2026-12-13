import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as Services from '../../../shared/onDemand/onDemandServiceAreas';

// Ryan, 2026-11-24: "THis is like the 6th time i have said to remove the on demand booking info", and earlier (CIV-1784):
// "this isnt for ppl using it like google maps". Atlas is not a trip-planning tool, so no booking info anywhere: no booking
// field in the on-demand data, and no app names, booking links, phone numbers or booking-ahead rules in zone text.
const root = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const onDemandConfigs = readdirSync(resolve(root, 'config/on-demand')).filter(f => f.endsWith('.json')).map(f => `config/on-demand/${f}`);
// shared/onDemand holds the on-demand data since CIV-3189; it is read with src/data, so the move never left it unchecked.
const dataFiles = ['src/data', 'shared/onDemand'].flatMap(dir => readdirSync(resolve(root, dir)).filter(f => /\.tsx?$/.test(f)).map(f => `${dir}/${f}`));
const codeFiles = ['src/App.tsx', 'shared/onDemandAvailability.ts', 'src/components/Interval/AgencyCard.tsx', 'src/components/Interval/agencyCard/agencyRoutes.ts', 'src/components/Interval/agencyCard/onDemandHours.tsx', 'src/components/Interval/agencyCard/OnDemandServiceCard.tsx', 'src/components/Interval/agencyCard/RouteListSection.tsx', 'mcp/onDemandTools.ts'];

// Zone text fields a rider reads on the zone card or in the MCP's on_demand_zones answer.
const ZONE_TEXT_FIELDS = ['serviceName', 'serviceHours', 'hoursNote', 'tripRules'];
const BOOKING_TEXT = [
  /\bbook(?:ing|ed)?\b(?! ?let)/i, // "Book in the app", "booking ahead", "must be booked"
  /\b(?:the|its|our) [\w/ -]{0,40}\bapp\b/i, // "in the GPM Connect app"
  /\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/, // phone numbers
  /\bcall(?: or text)?\b/i,
  /ridewithvia|rideco|\bbook\.[a-z]/i,
];

function zoneTexts(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach(v => zoneTexts(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (ZONE_TEXT_FIELDS.includes(k) && typeof v === 'string') out.push(v);
      else zoneTexts(v, out);
    }
  }
  return out;
}

describe('no on-demand booking info (Ryan, 2026-11-24)', () => {
  it('no booking field in the on-demand data or the code that reads it', () => {
    const offenders = [...onDemandConfigs, ...dataFiles, ...codeFiles].filter(f => /\bbooking(?:Info|Url)\b/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  // CIV-5097 (#1570): who may ride (ages to ride alone, who rides with an adult) is a rider rule, not service data; the
  // map card already left it out, and the data and the MCP's on_demand_zones drop it too.
  it('no rider rules (an eligibility field) in the on-demand data or the code that reads it', () => {
    const offenders = [...onDemandConfigs, ...dataFiles, ...codeFiles].filter(f => /["']?\beligibility["']?\s*[:?]/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('no booking text in any zone text field of the on-demand configs', () => {
    const offenders: string[] = [];
    for (const f of onDemandConfigs) {
      for (const text of zoneTexts(JSON.parse(read(f)))) {
        if (BOOKING_TEXT.some(re => re.test(text))) offenders.push(`${f}: ${text.slice(0, 120)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no booking text in any zone text field of the built-in service areas', () => {
    const offenders = zoneTexts(Object.values(Services)).filter(text => BOOKING_TEXT.some(re => re.test(text)));
    expect(offenders).toEqual([]);
  });

  // #1798: VIA's Southeast zones showed a raw source citation (booklet page and URLs) as their hours note.
  // Sources belong in the source fields, never in text a rider reads on the zone card.
  it('no URLs in any zone text field', () => {
    const URL_TEXT = /https?:\/\/|www\.|\.pdf\b/i;
    const offenders = [
      ...onDemandConfigs.flatMap(f => zoneTexts(JSON.parse(read(f))).map(text => `${f}: ${text}`)),
      ...zoneTexts(Object.values(Services)),
    ].filter(text => URL_TEXT.test(text.replace(/^config\/on-demand\/[\w.-]+: /, '')));
    expect(offenders).toEqual([]);
  });

  it('the zone card has no Booking section', () => {
    for (const f of ['src/components/Interval/AgencyCard.tsx', 'src/components/Interval/agencyCard/agencyRoutes.ts', 'src/components/Interval/agencyCard/onDemandHours.tsx', 'src/components/Interval/agencyCard/OnDemandServiceCard.tsx', 'src/components/Interval/agencyCard/RouteListSection.tsx']) expect(read(f), f).not.toMatch(/>\s*Booking\s*</);
  });
});
