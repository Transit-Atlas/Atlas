import { describe, expect, it } from 'vitest';
import { checkedValues } from './argumentCheck';
import { TOOLS } from './toolDefs';
import { LIST_PAGE_MAX } from '../shared/rules/limits';
import { CUTOFF_LIMITS, STOP_NOW_MAX_ARRIVALS } from '../shared/rules/live';

// #1707: a value a tool can't use was replaced or clamped with no note (day "Holiday" read as Weekday in every tool).
const check = (tool: string, args: Record<string, unknown>) => checkedValues(tool, TOOLS.find(t => t.name === tool)!.inputSchema as never, args);
const refused = (tool: string, args: Record<string, unknown>, arg: string) => expect(() => check(tool, args)).toThrow(new RegExp(`^${arg} `));

describe('argument values a tool can\'t use are refused (#1707)', () => {
  it('day: an unknown word is refused in every tool that takes a day', () => {
    const withDay = TOOLS.filter(t => 'day' in ((t.inputSchema as { properties?: object }).properties ?? {}));
    expect(withDay.length).toBeGreaterThan(5);
    for (const t of withDay) for (const day of ['Holiday', 'Friday', 'weekend']) refused(t.name, { day }, 'day');
  });
  it('an enum value in another case, or with its hours, reads as listed', () => {
    expect(check('route_frequency', { day: 'weekday' }).day).toBe('Weekday');
    expect(check('routes_at_frequency', { period: 'AM peak (6–9 AM)' }).period).toBe('AM peak');
  });
  it('period "all night" is not All day', () => refused('route_reliability', { period: 'all night' }, 'period'));
  it('every must be over 0', () => { refused('routes_at_frequency', { every: -5 }, 'every'); refused('compare_agencies', { every: 0 }, 'every'); });
  it('limit, offset and count are refused outside their range, never clamped', () => {
    refused('rank_agencies', { limit: 0 }, 'limit');
    refused('schedule_changes', { limit: LIST_PAGE_MAX + 1 }, 'limit');
    refused('schedule_changes', { offset: -1 }, 'offset');
    refused('stop_now', { count: STOP_NOW_MAX_ARRIVALS + 1 }, 'count');
    refused('stop_now', { count: 'abc' }, 'count');
    expect(check('stop_now', { count: '3' }).count).toBe(3);
  });
  it('gapped_factor at the shared minimum passes, below it is refused', () => {
    const { min, step } = CUTOFF_LIMITS.gappedFactor;
    for (const tool of ['route_bunching', 'stop_now', 'route_now']) {
      expect(check(tool, { gapped_factor: min }).gapped_factor).toBe(min);
      refused(tool, { gapped_factor: min - step }, 'gapped_factor');
    }
  });
  it('kind, order and rank_by outside their lists are refused', () => {
    refused('rank_agencies', { kind: 'tram' }, 'kind');
    refused('rank_agencies', { order: 'bogus' }, 'order');
    refused('rank_agencies', { rank_by: 'bogus' }, 'rank_by');
  });
  it('a value it takes passes unchanged', () => {
    expect(check('route_frequency', { day: 'Sunday', route: '504' })).toEqual({ day: 'Sunday', route: '504' });
  });
});
