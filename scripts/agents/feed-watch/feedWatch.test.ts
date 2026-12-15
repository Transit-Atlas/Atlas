import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { GateFlag } from '../../../pipeline/releaseDiff.js';
import { lineEvidence, lostLineIds, heldFeedTargets, type Tables } from './evidence.js';
import { ANSWER_TOOL, FINDING_SCHEMA, feedWatchIssue, leakedField, markerFor, settledVerdict, type Finding } from './feed-watch.js';

describe('leakedField (CIV-4062)', () => {
  const clean: Finding = { verdict: 'publisher-error', summary: 'Route 20 ends on 1 Dec.', lines: [{ line: '20', explanation: 'Its only calendar ended.' }], email: { subject: 'Route 20 end date', body: 'Is 1 Dec right?' } };
  it('passes a clean finding and answers through the strict tool', () => {
    expect(leakedField(clean)).toBeNull();
    expect(leakedField({ ...clean, email: null })).toBeNull();
    expect(ANSWER_TOOL.schema).toBe(FINDING_SCHEMA);
  });
  it('names the first field with leaked markup', () => {
    expect(leakedField({ ...clean, summary: 'Ends.}}</parameter>Wait, that last line is malformed.{' })).toBe('summary');
    expect(leakedField({ ...clean, lines: [{ line: '20', explanation: 'See ```json' }] })).toBe('lines');
    expect(leakedField({ ...clean, email: { subject: 'Hi', body: '<invoke name="x">' } })).toBe('email');
  });
});

const red = (slug: string, flag: GateFlag['flag'], message: string, sort: 'publisher' | 'ryan' = 'ryan', allowed = false): GateFlag =>
  ({ slug, flag, level: 'red', message, sort, ...(allowed ? { allowed } : {}) });

describe('lostLineIds', () => {
  it('reads both item kinds from a line-lost message', () => {
    expect(lostLineIds('2 lines live has are gone, with no later service in this feed (10 not in the feed; 22X calendar "Fall 2026" ended 20261201, though its name runs to 2027-05)'))
      .toEqual(['10', '22X']);
  });
  it('drops the "..." of a cut list and returns nothing without a list', () => {
    expect(lostLineIds('11 lines live has are gone, with no later service in this feed (A not in the feed; ...)')).toEqual(['A']);
    expect(lostLineIds('no list')).toEqual([]);
  });
});

describe('heldFeedTargets', () => {
  it('takes only agencies held (red, not allowed) for a drop, with the gate sort', () => {
    const targets = heldFeedTargets({ flags: [
      red('a', 'line-lost', 'x (1 not in the feed)'),
      red('b', 'line-lost', 'x (2 calendar "S" ended 20261101)', 'publisher'),
      red('c', 'line-lost', 'x (3 not in the feed)', 'ryan', true),
      red('d', 'headway-shift', 'halved'),
      { slug: 'e', flag: 'drop', level: 'yellow', message: 'seasonal' },
    ] });
    expect(targets.map(t => [t.slug, t.sort, t.lines])).toEqual([['a', 'ryan', ['1']], ['b', 'publisher', ['2']]]);
  });
});

const tables: Tables = {
  routes: [{ route_id: 'r10', route_short_name: '10', route_long_name: 'Main St' }, { route_id: 'r22', route_short_name: '22', route_long_name: '' }],
  trips: [{ route_id: 'r10', service_id: 'WK', trip_id: 't1' }, { route_id: 'r10', service_id: 'WK', trip_id: 't2' }, { route_id: 'r10', service_id: 'HOL', trip_id: 't3' }],
  calendar: [{ service_id: 'WK', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260901', end_date: '20261130' }],
  calendar_dates: [{ service_id: 'HOL', date: '20261225', exception_type: '1' }, { service_id: 'HOL', date: '20261101', exception_type: '1' }, { service_id: 'WK', date: '20261127', exception_type: '2' }],
  feed_info: [{ feed_start_date: '20260901', feed_end_date: '20270531', feed_version: 'v7', feed_contact_email: 'gtfs@example.org' }],
};

describe('lineEvidence', () => {
  const ev = lineEvidence(tables, ['r10', '22', 'gone'], '20261204');
  it('matches by route id, then short name, and marks a line the feed lacks', () => {
    expect(ev.lines.map(l => [l.line, l.route?.id ?? null, l.trips])).toEqual([['r10', 'r10', 3], ['22', 'r22', 0], ['gone', null, 0]]);
  });
  it('gives each serving calendar its dates, weekdays and added dates from today', () => {
    expect(ev.lines[0].services).toEqual([
      { serviceId: 'HOL', trips: 1, start: null, end: null, weekdays: null, addedFromToday: 1, lastAdded: '20261225' },
      { serviceId: 'WK', trips: 2, start: '20260901', end: '20261130', weekdays: 'MTWTF--', addedFromToday: 0, lastAdded: null },
    ]);
  });
  it('reads feed_info', () => {
    expect([ev.feedStart, ev.feedEnd, ev.feedVersion, ev.contact]).toEqual(['20260901', '20270531', 'v7', 'gtfs@example.org']);
  });
});

describe('feedWatchIssue', () => {
  const target = heldFeedTargets({ flags: [red('a', 'line-lost', 'x (r10 not in the feed)')] })[0];
  const ev = lineEvidence(tables, target.lines, '20261204');
  const base: Finding = { verdict: 'real-loss', summary: 'Route 10 is gone.', lines: [{ line: 'r10', explanation: 'its weekday calendar ended Nov 30' }], email: null };

  it('sends a real loss to Strategy (Todo, Lead Claude, Chat: Strategy), never Waiting on Ryan, with options, proof and the dedupe marker (CIV-5883)', () => {
    const issue = feedWatchIssue('Agency A', target, ev, base);
    expect(issue.labels).toEqual(['Claude', 'Chat: Strategy']);
    expect(issue.state).toBe('Todo');
    expect(issue.title).toBe('Agency A: 1 route would drop off the map. Real loss?');
    expect(issue.description).toContain('1. Keep holding');
    expect(issue.description).toContain('a:line-lost');
    expect(issue.description).toContain('| 10 Main St | yes | 3 |');
    expect(issue.description).toContain(markerFor('a', ['r10']));
  });

  it('sends a publisher error with an email to Instinct, with no Chat label', () => {
    const issue = feedWatchIssue('Agency A', target, ev, { ...base, verdict: 'publisher-error', email: { subject: 'Route 10 calendar ends early', body: 'Hello,\nPlease check.' } });
    expect(issue.labels).toEqual(['Instinct']);
    expect(issue.labels.some(l => l.startsWith('Chat'))).toBe(false);
    expect(issue.state).toBe('Todo');
    expect(issue.title).toBe('Email Agency A: Route 10 calendar ends early');
    expect(issue.description).toContain('**To:** gtfs@example.org');
    expect(issue.description).toContain('> Hello,\n> Please check.');
  });

  it('treats a publisher error without an email as unclear, for Strategy', () => {
    const f: Finding = { ...base, verdict: 'publisher-error' };
    expect(settledVerdict(f)).toBe('unclear');
    expect(feedWatchIssue('Agency A', target, ev, f).labels).toEqual(['Claude', 'Chat: Strategy']);
  });

  it('files no finding as Waiting on Ryan (CIV-5883)', () => {
    const verdicts: Finding[] = [base, { ...base, verdict: 'unclear' }, { ...base, verdict: 'publisher-error' },
      { ...base, verdict: 'publisher-error', email: { subject: 's', body: 'b' } }];
    for (const f of verdicts) expect(feedWatchIssue('Agency A', target, ev, f).state).not.toBe('Waiting on Ryan');
    expect(readFileSync(new URL('./feed-watch.ts', import.meta.url), 'utf8')).not.toMatch(/Waiting on Ryan/);
  });
});
