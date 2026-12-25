import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * CIV-7187: the check's judging side reads the timetable with its own code. A check that imported the pipeline's reading or
 * the card's counting would repeat their mistakes. Reads the files as text; scripts/ops/guard-tests.txt lists it.
 */
const ROOT = new URL('../card-timetable/', import.meta.url).pathname;
const ALLOWED = new Set(['jszip', './gtfs', './words', './judge', './closer', '../../../shared/rules/periods', '../../../shared/rules/days', '../../../shared/rules/frequency',
  // Generic helpers that read and count no timetable: the CSV line splitter and the public tier a wait falls in.
  '../../../shared/csvText', '../../../shared/publicTierIndex']);

describe('the judging side imports no reading or counting code of the app', () => {
  it.each(['gtfs.ts', 'words.ts', 'judge.ts', 'closer.ts', 'changes.ts', 'listing.ts'])('%s', file => {
    const imported = [...readFileSync(ROOT + file, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)['"]([^'"]+)['"]/gm)].map(m => m[1]);
    expect(imported.filter(path => !ALLOWED.has(path))).toEqual([]);
  });
});
