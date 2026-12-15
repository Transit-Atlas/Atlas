/**
 * Atlas-Internal#1787 (CIV-5927): buses_needed said any frequency from 1 to 60 minutes works, but an agency whose Studio
 * file has only the preset figures (TTC's, until its next rebuild) had none for every 5. The note now says presets only there.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { STUDIO_TARGETS } from '../shared/studioVehicles';
import { headwayEveryList } from '../shared/headwayText';

describe('buses_needed says when an agency has only the preset figures (#1787)', () => {
  it('picks the presets-only note when any group lacks any-minute figures', () => {
    const src = readFileSync(new URL('./tools.ts', import.meta.url), 'utf8');
    expect(src).toContain('targetsNote: res.groups.every(g => g.vehicleMinutes != null) ? MCP_ANSWER_NOTES.targets(vehicles) : MCP_ANSWER_NOTES.targetsPresetsOnly(vehicles),');
  });
  it('names the presets from the shared list and says other frequencies have no figure yet', () => {
    const note = MCP_ANSWER_NOTES.targetsPresetsOnly('buses');
    expect(note).toContain(`only at the preset ${headwayEveryList(STUDIO_TARGETS, 'comma')} minutes`);
    expect(note).toMatch(/For any other frequency, say Atlas has no figure yet/);
    expect(note).not.toMatch(/any frequency from/);
  });
});
