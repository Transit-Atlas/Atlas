import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERIOD_IN_SENTENCE, PERIOD_WORD } from '../periodWords';
import { FEATURES_INVENTORY, FEATURE_OTHER_VERSIONS } from '../featureInventory';
import { PERIOD_KEYS } from '../rules/periods';
import { describeDayAndPeriod } from '../../src/utils/mapExportDetails';

// CIV-3947: the map export's periodPhrase and the data check report's PERIOD_WORDS moved onto PERIOD_WORD; each key reads
// exactly what both printed before.
const BEFORE = { amPeak: 'AM peak', midday: 'midday', pmPeak: 'PM peak', evening: 'evening', late: 'late', overnight: 'overnight' };

describe('PERIOD_WORD, a time of day\'s bare name in a sentence (CIV-3947)', () => {
  it('reads what the hand-typed copies read, for every period', () => {
    expect(Object.keys(PERIOD_WORD)).toEqual(PERIOD_KEYS);
    expect(PERIOD_WORD).toEqual(BEFORE);
  });

  // CIV-5848: in-sentence phrases derive from PERIOD_WORD (exact wording preserved); site feature copy names no
  // part of the day outside the shared labels ("morning rush"/"rush hour" read as extra periods).
  it('derives PERIOD_IN_SENTENCE from PERIOD_WORD with the same wording as before', () => {
    expect(PERIOD_IN_SENTENCE).toEqual({
      all: 'across the day', amPeak: 'in the AM peak', midday: 'at midday', pmPeak: 'in the PM peak',
      evening: 'in the evening', late: 'late at night', overnight: 'overnight',
    });
  });

  it('keeps morning rush and rush hour out of the feature inventory copy', () => {
    const copy = [
      ...FEATURES_INVENTORY.flatMap(f => [f.short, f.long]),
      ...Object.values(FEATURE_OTHER_VERSIONS).flatMap(vs => vs.flatMap(v => [v.short, v.long])),
    ].join('\n');
    expect(copy).not.toMatch(/morning rush|rush hour/i);
  });

  // CIV-5848: MCP-facing source names no part of the day outside the six labels and never hand-cases a label. The
  // generated methods doc is left out: its "rush hour" is the Part-time pattern's own wording, not a period name.
  it('keeps invented period names and hand-cased labels out of the MCP source', () => {
    const dir = join(__dirname, '../../mcp');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter(f => f.endsWith('.ts') && !f.includes('__tests__') && !f.endsWith('.generated.ts'));
    const hits = files.flatMap(f => readFileSync(join(dir, f), 'utf8').split('\n')
      .filter(line => /morning rush|rush hour|early morning|PERIOD_LABELS\[[^\]]+\]\.(replace|toLowerCase)/i.test(line))
      .map(line => `${f}: ${line.trim()}`));
    expect(hits).toEqual([]);
  });

  it('gives the map export the same day and period line', () => {
    for (const k of PERIOD_KEYS) expect(describeDayAndPeriod('Saturday', k)).toBe(`Saturday ${BEFORE[k]}`);
    expect(describeDayAndPeriod('Sunday', 'all')).toBe('Sunday, across the day');
  });
});
