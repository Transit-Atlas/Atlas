/**
 * CIV-5441 (Atlas-Internal#1692): YRT 320's evening schedule_changes row read "every 11 min until 9:39 PM" beside "typical
 * wait 81 → 11 min". A part-period row's waits include the period's start or end, so it gives the card's words alone.
 */
import { describe, expect, it } from 'vitest';
import { changeRow } from './scheduleChangesTools';

const base = { route: '320', name: 'JANE EXPRESS', period: 'Evening', hours: '7–11 PM', before: 81, after: 11, beforeRuns: true, afterRuns: true, better: true, tripsBefore: 128, tripsAfter: 132, publicChange: true };

describe('schedule_changes part-period rows (CIV-5441)', () => {
  it('a part-period row gives the card words, never the edge-inclusive wait', () => {
    const row = changeRow({ ...base, cardWords: { before: 'every 11 min until 9:39 PM', after: 'every 11 min until 10:12 PM' } } as Parameters<typeof changeRow>[0]);
    expect([row.before, row.after]).toEqual(['every 11 min until 9:39 PM', 'every 11 min until 10:12 PM']);
    expect(row).not.toHaveProperty('waitMinutes');
  });

  it('a whole-period row keeps its typical wait', () => {
    const row = changeRow({ ...base, before: 20, after: 15, cardWords: null } as Parameters<typeof changeRow>[0]);
    expect(row).toHaveProperty('waitMinutes', 'typical wait 20 → 15 min');
  });
});

// CIV-5495 (Atlas-Internal#1705): HSR 03 AM peak "every 20 min" to "every 15 min from 6:29 AM" read better=false from the
// edge-inclusive waits. A part-period row gives no better/worse; a whole-period row keeps it.
describe('schedule_changes part-period rows give no better/worse (CIV-5495)', () => {
  it('leaves better out of a part-period row', () => {
    const row = changeRow({ ...base, before: 20, after: 29, better: false, cardWords: { before: 'every 20 min', after: 'every 15 min from 6:29 AM' } } as Parameters<typeof changeRow>[0]);
    expect(row).not.toHaveProperty('better');
  });
  it('keeps better on a whole-period row', () => {
    const row = changeRow({ ...base, before: 66, after: 60, better: true, cardWords: null } as Parameters<typeof changeRow>[0]);
    expect(row).toHaveProperty('better', true);
  });
});
