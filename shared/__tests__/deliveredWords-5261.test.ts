import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DELIVERED_BY_DAY_LABEL, DELIVERED_SHARE_WORDS } from '../liveWording';
import { PHONE_METHOD_TEXT, deliveredText } from '../liveGlossary';

// CIV-5261 (Atlas-Internal#1620): a trip Live didn't see isn't known not to have run; Delivered is told in the settled words.
describe('Delivered never says unseen trips didn\'t run (CIV-5261)', () => {
  it('every Delivered line reads the settled share words', () => {
    for (const text of [DELIVERED_BY_DAY_LABEL, PHONE_METHOD_TEXT.delivered, deliveredText()]) expect(text).toContain(DELIVERED_SHARE_WORDS);
  });
  it('no Live copy string calls the delivered share "trips that ran"', () => {
    for (const f of ['liveWording.ts', 'liveGlossary.ts']) {
      const code = readFileSync(join(import.meta.dirname, '..', f), 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      expect(code, f).not.toMatch(/['"`][^'"`]*\b(trips that (actually )?ran|that actually ran)\b/);
    }
  });
});
