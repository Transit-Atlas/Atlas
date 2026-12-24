import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-5554 (Ryan: "it does not look like an agency card whatsoever"; "i thought we were basically merging this card to look like
// the normal live card"): Studio Live's network card is the agency card: the panel itself, with the main map card's own head
// (AgencyCardHeader) and Live's figures as its sections, never a card shell nested inside the panel. Fleet, Schedules and
// the vehicles-only Live panel draw that same shared head (AgencyCardHeader) with their own figures below it.
const src = (p: string) => readFileSync(join(import.meta.dirname, '..', p), 'utf8');

describe('one agency card head for the main map and Studio Live (CIV-5554)', () => {
  it("Studio Live draws the main map's AgencyCard; Fleet and the vehicles-only panel draw its shared head; no file in Studio draws an agency card of its own", () => {
    expect(src('components/Interval/AgencyCard.tsx')).toMatch(/<AgencyCardHeader\b/);
    expect(src('apps/studio/Live.tsx')).toMatch(/<AgencyCard agency=\{agencyEntry\}[^\n]*onInfoOpen=\{onInfoOpen\}[^\n]*live=\{/);
    // CIV-6087: the pages take the whole top (count, Agency details, flag), never the card's head with parts of their own.
    for (const f of ['Fleet.tsx', 'LiveVehiclesOnly.tsx']) {
      expect(src(`apps/studio/${f}`), f).toMatch(/<AgencyPageHeader agency=/);
      expect(src(`apps/studio/${f}`), f).not.toMatch(/<AgencyCardHeader\b/);
    }
    expect(src('components/Interval/agencyCard/AgencyCardHeader.tsx')).toMatch(/export function AgencyPageHeader[\s\S]*<AgencyCardHeader agency=/);
    // The card's internal parts stay inside the card: Studio draws the whole card or its shared head, never the parts between.
    const studio = readdirSync(join(import.meta.dirname, '../apps/studio'), { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !f.includes('__tests__'));
    expect(studio.length).toBeGreaterThan(10);
    for (const f of studio) expect(src(`apps/studio/${f}`), f).not.toMatch(/\b(AgencyCardTop|useAgencyCardHead|agencyCardTitle|buildHeaderSummary)\b/);
  });
  it('the head reads name, place and links in one place', () => {
    const card = src('components/Interval/AgencyCard.tsx');
    expect(card).not.toMatch(/agencyCardTitle\(|areaLinkFor\(/);
    expect(src('components/Interval/agencyCard/AgencyCardHeader.tsx')).toMatch(/export function useAgencyCardHead/);
  });
  it("Studio Live's network view no longer nests a card shell inside its panel", () => {
    const live = src('apps/studio/Live.tsx');
    const network = live.slice(live.indexOf('CIV-5554 (Ryan: "it does not look like an agency card whatsoever"'));
    expect(network.slice(0, network.indexOf('</StudioPanel>'))).not.toMatch(/<SidebarCardShell>/);
  });
  it("Studio's week tables are the narrow ones, and the card's figures have the head's side margins", () => {
    expect((src('apps/live/components/tool/useLiveBody.tsx').match(/<WeekTable [^>]*\bnarrow\b/g) ?? []).length).toBe(2); // the agency's and a route's one table (CIV-5473)
    expect(src('apps/studio/Live.tsx')).toContain('<PanelBody className="px-4 pt-2 pb-2">');
  });
});
