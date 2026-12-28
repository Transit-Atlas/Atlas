import { describe, expect, it, vi } from 'vitest';

vi.mock('./atlasData', async orig => ({ ...(await orig<typeof import('./atlasData')>()), publicAgencies: async () => [], catalogNamesIn: async (names: string[]) => names, creditsFor: async (names: string[]) => names.map(n => ({ agencies: [n], label: `Schedules provided by ${n}.`, href: 'https://example.org/licence' })) }));
const { withScheduleWarning, withoutCredit } = await import('./toolHelpers');

// #1591: find_route's closest guesses for a name that matches no agency carried a feed credit (NCSU Wolfline's, for
// "West Coast Express"): they give none of that agency's data, so they carry none. An answer that uses an agency's data still does.
describe('closest guesses carry no feed credit (#1591)', () => {
  it('leaves the credit off a guessed answer and keeps it on one that uses the agency', async () => {
    const h = withScheduleWarning({
      guess: async (_a: Record<string, unknown>) => withoutCredit({ result: '"West Coast Express" matches no agency here; these are the closest.', matches: [{ agency: 'NCSU Wolfline' }] }),
      used: async (_a: Record<string, unknown>) => ({ result: '"Kingston Transit" matches one agency.', matches: [{ agency: 'Kingston Transit' }] }),
    });
    expect(await h.guess({})).not.toHaveProperty('credit');
    expect(await h.used({})).toMatchObject({ credit: expect.stringContaining('Kingston Transit') });
  });
});
