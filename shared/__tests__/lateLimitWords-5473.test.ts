// CIV-5473 (Strategy's pick, delegated by Ryan: "This is silly ask Strategy"): the late limit reads the same everywhere, "more than
// 5½ min" for Atlas's window and the agency's own where it publishes one (TTC "more than 5 min"), never CIV-3151's "5½+ min".
import { describe, expect, it } from 'vitest';
import { lateCardNote, lateKeyLimit, lateLimitText, onTimeWindowWords } from '../liveWording';

describe('one set of late-limit words (CIV-5473)', () => {
  it('Atlas\'s window', () => {
    const w = onTimeWindowWords('yrt');
    expect(lateKeyLimit(w)).toBe(lateLimitText(w));
    expect(`${lateKeyLimit(w)} late`).toBe('more than 5½ min late');
    expect(lateCardNote(w)).toBe('Late: more than 5½ min behind schedule.');
  });

  it('TTC\'s own window', () => {
    const w = onTimeWindowWords('ttc');
    expect(`${lateKeyLimit(w)} late`).toBe('more than 5 min late');
    expect(lateCardNote(w)).toBe('Late: more than 5 min behind schedule.');
  });

  it('no "+ min" form is left', () => {
    expect(lateKeyLimit()).not.toMatch(/\+/);
  });
});
