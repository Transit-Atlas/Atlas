import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { weekNotes } from '../../live/components/tool/useLiveBody';
import { STUDIO_GLANCE, LATE_LIMIT_TEXT, lateCardNote } from '../../../../shared/liveWording';

// CIV-5554 / CIV-5552 (Ryan, Studio Live's agency card: "4 different notices", "we state the same thing twice", "it literally
// says 'All routes · Evening' twice"): one card says its scope and time of day once (over the week's figures) and the late
// limit once (the CIV-2222 footnote); every measure is a table row.
const src = (p: string) => readFileSync(p, 'utf8');
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('Studio Live agency card says each thing once (CIV-5554)', () => {
  it('the scope and time of day appear once: over the split bar, not the card head or the week table', () => {
    expect(count(src('src/apps/studio/Live.tsx'), /agencyWeekScope\(/g)).toBe(0);
    expect(count(src('src/apps/studio/LiveGlance.tsx'), /<CardSectionLabel>\{title\}/g)).toBe(1);
    expect(src('src/apps/live/components/tool/useLiveBody.tsx')).not.toMatch(/key: 'week', size: 'medium' as const, node: <WeekTable tiles=\{tiles\} \{\.\.\.weekCaptions[^>]*\bscope=/);
  });
  it('one note under the table: the late limit and the days left out together', () => {
    const left = { text: 'Dec 4 left out', title: 'Dec 4 left out because of gaps in the recordings that day' };
    expect(weekNotes(left, lateCardNote(), true)).toEqual({ excluding: null, lateNote: `${lateCardNote()} ${left.title}.` });
    expect(weekNotes(left, lateCardNote(), false)).toEqual({ excluding: left.text, excludingTitle: left.title, lateNote: lateCardNote() });
    expect(weekNotes({ text: null }, lateCardNote(), true)).toEqual({ excluding: null, lateNote: lateCardNote() });
    // The network's table and a route's both take it.
    expect(count(src('src/apps/live/components/tool/useLiveBody.tsx'), /\{\.\.\.weekNotes\(weekLeft, lateNote, inStudio\)\}/g)).toBe(2);
  });
  it("the note's Learn more opens About's Live part, where every measure is explained (CIV-1960)", () => {
    expect(src('src/apps/live/components/WeekTable.tsx')).toContain('aboutLive ? OPEN_ABOUT_LIVE_EVENT : OPEN_LATE_LIMIT_EVENT');
  });
  it('the late limit appears once: the footnote, not the legend', () => {
    expect(STUDIO_GLANCE.lateShort).not.toContain(LATE_LIMIT_TEXT);
    expect(lateCardNote()).toContain(LATE_LIMIT_TEXT);
    expect(src('src/apps/studio/LiveGlance.tsx')).not.toMatch(/G\.lateAt\(/);
  });
  it('every measure is a table row, never a "Same as last week" sentence', () => {
    expect(src('src/apps/live/components/WeekTable.tsx')).not.toMatch(/sameAsLastWeekText\(/);
  });
  it('figures never clip: row names wrap, figures stay on one line', () => {
    const f = src('src/apps/live/components/FiguresCard.tsx');
    expect(f).toMatch(/FIGURE_ROW_LABEL = '[^']*whitespace-normal/);
    expect(f).toMatch(/FIGURE_MAIN = '[^']*whitespace-nowrap/);
  });
});

// Every Studio page that opens on an agency opens with the same shared card top: Live draws the whole AgencyCard
// (its figures inside it), Fleet and Schedules and the vehicles-only Live panel draw AgencyCardHeader with their
// own figures below it. StudioNoData is the exception by design: it opens on a no-data note, not an agency.
describe('every Studio page opens on the shared agency card top', () => {
  it('Live draws the main map\'s AgencyCard', () => {
    expect(src('src/apps/studio/Live.tsx')).toMatch(/<AgencyCard agency=\{agencyEntry\}[^\n]*live=\{/);
  });
  it('Fleet and Schedules draw AgencyPageHeader, with no heading of their own', () => {
    const fleet = src('src/apps/studio/Fleet.tsx');
    expect(fleet).toMatch(/<AgencyPageHeader agency=\{agencyEntry\}/);
    expect(fleet).not.toMatch(/\bfleetHeading\(/);
    expect(fleet).not.toMatch(/<Widget\b/);
  });
  it('the vehicles-only Live panel draws AgencyPageHeader', () => {
    expect(src('src/apps/studio/LiveVehiclesOnly.tsx')).toMatch(/<AgencyPageHeader agency=\{agencyEntry\}/);
  });
  it('no Studio page copies the card\'s internals, and the no-data note draws no agency top', () => {
    for (const f of ['src/apps/studio/Live.tsx', 'src/apps/studio/Fleet.tsx', 'src/apps/studio/LiveVehiclesOnly.tsx'])
      expect(src(f), f).not.toMatch(/\b(AgencyCardTop|useAgencyCardHead|agencyCardTitle|buildHeaderSummary)\b/);
    expect(src('src/apps/studio/StudioNoData.tsx')).not.toMatch(/\b(AgencyCard|AgencyCardHeader|AgencyPageHeader)\b/);
  });
});
