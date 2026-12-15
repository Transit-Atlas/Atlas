/**
 * CIV-5955 (Atlas-Internal#1850; accuracy first): on the public link, Spokane's Live answers said "Atlas Live doesn't record
 * Spokane Transit Authority", which is false: Live records it and holds its figures back. They now say Live has no public
 * figures for it, with no reason given; an agency Live really doesn't record keeps "doesn't record".
 */
import { afterEach, describe, expect, it } from 'vitest';
import { liveHeldBack, useRequestLiveSlugs } from '../shared/liveAccess';
import { MCP_ANSWER_NOTES } from './answerNotes';

afterEach(() => useRequestLiveSlugs(() => []));
const sta = { name: 'Spokane Transit Authority' };
const notes = (held: boolean) => [
  MCP_ANSWER_NOTES.liveNotRecorded(sta, held), MCP_ANSWER_NOTES.routesNotRecorded(sta, held), MCP_ANSWER_NOTES.vehiclesNotRecorded(sta, held),
  MCP_ANSWER_NOTES.speedNotRecorded(sta, held), MCP_ANSWER_NOTES.liveNotCovered(sta, held),
];

describe('Live held back reads "no public figures", not "doesn\'t record" (CIV-5955)', () => {
  it('Spokane is held back on the public link, not on its own link; others are not held back', () => {
    expect(liveHeldBack('spokane')).toBe(true);
    expect(liveHeldBack('ttc')).toBe(false);
    expect(liveHeldBack('octranspo')).toBe(false);
    useRequestLiveSlugs(() => ['spokane']);
    expect(liveHeldBack('spokane')).toBe(false);
  });

  it('every Live note for a held-back agency says it has no public figures and never that Live doesn\'t record or cover it', () => {
    for (const n of notes(true)) {
      expect(n).toMatch(/has no public figures for Spokane Transit Authority/);
      expect(n).not.toMatch(/doesn.t (record|cover)/);
    }
    for (const n of notes(false)) expect(n).toMatch(/doesn.t (record|cover) Spokane Transit Authority/);
  });
});
