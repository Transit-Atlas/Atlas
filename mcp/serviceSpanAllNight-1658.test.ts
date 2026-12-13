/**
 * Transit-Atlas/Atlas-Internal#1658 (CIV-5385): a route that runs all night has no first or last trip (#1867), so the
 * timetable never fills one in. Durham Region Transit's Sunday span read "first 1:15 AM" from night route N1's trips
 * after midnight, which belong to Saturday night.
 */
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

describe('an all-night route has no first trip from the timetable (#1658)', () => {
  it('keeps the all-night span as it is, without reading the timetable', async () => {
    const data = await import('./atlasData');
    let read = 0;
    data.useStore({ ...memoryStore({ catalog: [], meta: {}, files: {} }), timetableIndex: async () => { read++; return null; } });
    const { routeServiceSpan } = await import('./tools');
    const span = { first: null, last: null, breaks: [] };
    expect(await routeServiceSpan('drt', { span, routeIds: ['N1'], night: 30 }, 'Sunday')).toBe(span);
    expect(read).toBe(0);
    await routeServiceSpan('drt', { span, routeIds: ['1'], night: null }, 'Sunday');
    expect(read).toBeGreaterThan(0);
  });
});
