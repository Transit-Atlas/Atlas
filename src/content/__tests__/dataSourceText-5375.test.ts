import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dataSourceText } from '../../../shared/featureInventory';

// CIV-5375 (Ryan: "why does it say monday lol", "'usually shows on the map within a week' sounds unsure too"): the
// Where the Data Comes From paragraph names no weekday, hedges no timing and types no count.
describe('Where the Data Comes From (CIV-5375)', () => {
  const text = dataSourceText('{agencies}', '{countries}');
  it('names no weekday and no hedged timing', () => {
    expect(text).not.toMatch(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekly|daily|usually|within a)\b/i);
  });
  it('types no figure: every number comes from the caller', () => {
    expect(text.replace('{agencies}', '').replace('{countries}', '')).not.toMatch(/\d/);
    expect(text).toContain('{agencies}');
  });
  it('is defined once, in the central feature file (guard)', () => {
    const cards = readFileSync(new URL('../../../shared/noticeCopy/marketingCards.ts', import.meta.url), 'utf8');
    expect(cards).toContain("export { DATA_SOURCE_TITLE, dataSourceText } from '../featureInventory';");
    expect(cards).not.toMatch(/const dataSourceText/);
  });
});
