import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_ORIGIN } from '../../../shared/rules/paths';
import { freeingCallOffset, freesUpAt, isRef, limitText, refOf, requestMoreUrl, retryAfterSeconds, waitText } from './limitMessage';

describe('the limit answer (CIV-4354)', () => {
  const now = new Date('2026-12-06T10:40:00Z');

  it('finds the counted call whose ageing out brings the count under the cap', () => {
    expect(freeingCallOffset(300, 300)).toBe(0); // the oldest
    expect(freeingCallOffset(305, 300)).toBe(5); // a lowered cap: six must go
    expect(freeingCallOffset(10, 300)).toBe(0);
    expect(freesUpAt('2026-12-05T15:40:00.000Z').toISOString()).toBe('2026-12-06T15:40:00.000Z');
  });

  it('says how long until then, never a clock time', () => {
    expect(waitText(5 * 3_600_000)).toBe('in about 5 hours');
    expect(waitText(80 * 60_000)).toBe('in about an hour');
    expect(waitText(20 * 60_000)).toBe('in about 20 minutes');
    expect(waitText(10_000)).toBe('in about a minute');
    expect(waitText(-5)).toBe('in about a minute');
  });

  it("gives Ryan's words: when they can ask again, the in-app request, and the page", () => {
    const text = limitText(new Date('2026-12-06T15:40:00Z'), `${MCP_ORIGIN}/more/0123456789abcdef`, now);
    expect(text).toBe(`You've hit your limit for Atlas Studio. You can ask it questions again in about 5 hours. Need more? Ask me to request more for you, or use this page: ${MCP_ORIGIN}/more/0123456789abcdef`);
    expect(limitText(null, 'u', now)).toContain('You can ask it questions again within a day.');
  });

  it('keeps out the words Ryan ruled out (no link, calls, 24 hours, UTC or clock time)', () => {
    const text = limitText(new Date('2026-12-06T15:40:00Z'), `${MCP_ORIGIN}/more/0123456789abcdef`, now).replace(/https:\S+/, '');
    expect(text).not.toMatch(/\blink\b|\bcalls?\b|24 hours|UTC|\d:\d\d|AM|PM/);
  });

  it('tells clients when to retry', () => {
    expect(retryAfterSeconds(new Date('2026-12-06T15:40:00Z'), now)).toBe(String(5 * 3600));
    expect(retryAfterSeconds(new Date('2026-12-06T10:40:10Z'), now)).toBe('60');
    expect(retryAfterSeconds(null, now)).toBe('3600');
  });

  it('points to the page by a reference, never the token', () => {
    const hash = 'ab'.repeat(32);
    expect(refOf(hash)).toBe('abababababababab');
    expect(isRef(refOf(hash))).toBe(true);
    expect(isRef('abc')).toBe(false);
    expect(isRef('ABABABABABABABAB')).toBe(false);
    expect(requestMoreUrl('abababababababab')).toBe(`${MCP_ORIGIN}/more/abababababababab`);
    const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(index).toContain('requestMoreUrl(tester.ref)');
    expect(index).toContain('ref: refOf(hash)');
  });
});
