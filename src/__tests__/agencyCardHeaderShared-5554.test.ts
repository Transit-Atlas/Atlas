import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-5554 (Ryan: "it does not look like an agency card whatsoever"; "i thought we were basically merging this card to look like
// the normal live card"): Studio Live's network card is the agency card: the panel itself, with the main map card's own head
// (AgencyCardHeader) and Live's figures as its sections, never a card shell nested inside the panel.
const src = (p: string) => readFileSync(join(import.meta.dirname, '..', p), 'utf8');

describe('one agency card head for the main map and Studio Live (CIV-5554)', () => {
  it('both render AgencyCardHeader', () => {
    expect(src('components/Interval/AgencyCard.tsx')).toMatch(/<AgencyCardHeader\b/);
    expect(src('apps/studio/Live.tsx')).toMatch(/<AgencyCardHeader agency=\{agencyEntry\}/);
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
    expect((src('apps/live/components/tool/useLiveBody.tsx').match(/<WeekTable [^>]*\bnarrow\b/g) ?? []).length).toBe(4);
    expect(src('apps/studio/Live.tsx')).toContain('<PanelBody className="px-4 pt-2 pb-2">');
  });
});
