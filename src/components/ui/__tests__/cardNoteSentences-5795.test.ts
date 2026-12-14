import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as noticeCopy from '../../../../shared/noticeCopy';

/**
 * CIV-5795 (Ryan, 2026-12-14, of Fleet's "Atlas counts these from the schedule, so they don't include the agency's spare
 * buses.": "why is this bold"): CARD_NOTE is bold, for short labels beside a card's bold rows (a period name, a section
 * title). A full sentence is a notice and takes CARD_NOTICE, regular weight. Each element drawn with CARD_NOTE may hold no
 * sentence: no literal text ending in a full stop, no shared constant that is one, and none of the sentence notes below.
 */
const SRC = join(import.meta.dirname, '..', '..', '..');
const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' ? [] : walk(p);
  return /\.tsx$/.test(n) ? [p] : [];
});
/** Copy functions that return a sentence (CIV-5795's sweep). */
const SENTENCE_NOTES = ['scheduledVehiclesNote', 'recordedSince', 'COMPARE_B_PICKER_NOTE', 'MAP_EXPORT_WAITING', 'partial'];
const copy = noticeCopy as unknown as Record<string, unknown>;
const isSentence = (text: string) => /[a-z0-9)”’][.?!]$/.test(text.trim());

/** The rest of each line that opens an element with CARD_NOTE in its class: what it shows. */
function cardNoteContents(src: string): string[] {
  return src.split('\n').filter(l => /className=\{`?[^}]*\bCARD_NOTE\b/.test(l)).map(l => l.slice(l.search(/\bCARD_NOTE\b/)));
}

describe('CARD_NOTE holds no sentence (CIV-5795)', () => {
  const files = walk(SRC);
  it('finds the CARD_NOTE uses', () => expect(files.some(f => readFileSync(f, 'utf8').includes('CARD_NOTE'))).toBe(true));
  for (const f of files) {
    const contents = cardNoteContents(readFileSync(f, 'utf8'));
    if (!contents.length) continue;
    it(relative(SRC, f), () => {
      for (const c of contents) {
        for (const literal of c.split(/[{}]/).filter((_, i) => i % 2 === 0).map(t => t.replace(/<[^>]*>/g, '').replace(/^[^>]*>/, ''))) {
          expect(isSentence(literal), c).toBe(false);
        }
        for (const name of SENTENCE_NOTES) expect(c, name).not.toMatch(new RegExp(`\\b${name}\\b`));
        for (const ident of c.match(/\{([A-Z][A-Z0-9_]+)\}/g) ?? []) {
          const value = copy[ident.slice(1, -1)];
          if (typeof value === 'string') expect(isSentence(value), ident).toBe(false);
        }
      }
    });
  }
});
