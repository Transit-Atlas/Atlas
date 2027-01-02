import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GateFlag } from '../../../pipeline/releaseDiff.js';
import { lineEvidence, lostLineIds, heldFeedTargets, type Tables } from './evidence.js';
import { ANSWER_TOOL, FINDING_SCHEMA, feedWatchIssue, leakedField, markerFor, pauseVsLossLines, settledVerdict, whatFell, type Finding } from './feed-watch.js';

describe('spend recording (CIV-6105)', () => {
  it('records spend in a finally, so a later agency failing does not lose earlier spend', () => {
    const src = readFileSync(join(import.meta.dirname, 'feed-watch.ts'), 'utf8');
    expect(src).toMatch(/finally \{\s*recordSpend\('feed-watch', results/);
  });
});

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
  it('reads the CIV-5675 runs-again items (CATA, CIV-5846), not an empty list', () => {
    expect(lostLineIds('7 lines in the live release are missing from the new output (HU has no trips in the week read; runs again later in this feed, first on 20270111; NE has no trips in the week read; runs again later in this feed, first on 20270111)'))
      .toEqual(['HU', 'NE']);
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
      { serviceId: 'HOL', trips: 1, start: null, end: null, weekdays: null, addedFromToday: 1, lastAdded: '20261225', addedDates: ['20261101', '20261225'] },
      { serviceId: 'WK', trips: 2, start: '20260901', end: '20261130', weekdays: 'MTWTF--', addedFromToday: 0, lastAdded: null, addedDates: [] },
    ]);
  });
  it('classifies the mixed-calendar line as escalate, and a missing line as loss (CIV-5852)', () => {
    expect(ev.lines[0].pauseLoss.kind).toBe('escalate');
    expect(ev.lines[2].pauseLoss).toEqual({ kind: 'loss', restartDate: null, note: null });
  });
  it('reads feed_info', () => {
    expect([ev.feedStart, ev.feedEnd, ev.feedVersion, ev.contact]).toEqual(['20260901', '20270531', 'v7', 'gtfs@example.org']);
  });
});

// CIV-5852 pause fixture: no calendar row, service only from calendar_dates, none in the week from 20261204,
// restart 20261221. Loss fixture: a weekday calendar that ended 20260228 with nothing after it.
const pauseTables: Tables = {
  routes: [{ route_id: 'r77', route_short_name: '77', route_long_name: 'Break Loop' }, { route_id: 'r88', route_short_name: '88', route_long_name: 'Old Line' }],
  trips: [{ route_id: 'r77', service_id: 'BREAK', trip_id: 't1' }, { route_id: 'r88', service_id: 'OLD', trip_id: 't2' }],
  calendar: [{ service_id: 'OLD', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20260228' }],
  calendar_dates: [{ service_id: 'BREAK', date: '20261201', exception_type: '1' }, { service_id: 'BREAK', date: '20261221', exception_type: '1' }],
  feed_info: [{ feed_start_date: '20261201', feed_end_date: '20270531', feed_version: 'v9', feed_contact_email: 'gtfs@example.org' }],
};

describe('pauseVsLoss in lineEvidence (CIV-5852)', () => {
  const ev2 = lineEvidence(pauseTables, ['77', '88'], '20261204');
  it('classifies the dates-only line as a pause, naming its restart', () => {
    expect(ev2.lines[0].pauseLoss).toEqual({ kind: 'pause', restartDate: '20261221', note: 'pause until 20261221' });
    expect(pauseVsLossLines(ev2)).toContain('- 77: pause until 20261221');
  });
  it('classifies the ended line as a loss, never a pause', () => {
    expect(ev2.lines[1].pauseLoss.kind).toBe('loss');
    expect(pauseVsLossLines(ev2)).toContain('- 88: loss (no restart and no later service in this feed)');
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

  it('shows the CIV-5852 tree note in the gate output proof', () => {
    const pauseTarget = heldFeedTargets({ flags: [red('b', 'line-lost', 'x (77 has no trips in the week read; runs again later in this feed, first on 20261221)')] })[0];
    const pauseEv = lineEvidence(pauseTables, pauseTarget.lines, '20261204');
    const issue = feedWatchIssue('Agency B', pauseTarget, pauseEv, { ...base, lines: [{ line: '77', explanation: 'runs again 21 Dec' }] });
    expect(issue.description).toContain('**Feed gate tree (CIV-5852):**');
    expect(issue.description).toContain('- 77: pause until 20261221');
  });

  it('treats a publisher error without an email as unclear, for Strategy', () => {
    const f: Finding = { ...base, verdict: 'publisher-error' };
    expect(settledVerdict(f)).toBe('unclear');
    expect(feedWatchIssue('Agency A', target, ev, f).labels).toEqual(['Claude', 'Chat: Strategy']);
  });

  // Chapel Hill, 2026-12-28 (CIV-7766): held for a fall in trips and stops, with no route lost.
  const chapelHill = 'output would drop sharply against live data (stops 523 -> 327, Weekday stopsServed 522 -> 327, Weekday departures 1307 -> 243)';
  it('names what fell, and the allow for the check that held it, when no route is lost (CIV-8203)', () => {
    const held = heldFeedTargets({ flags: [red('chapel-hill-transit', 'drop', chapelHill)] })[0];
    const issue = feedWatchIssue('Chapel Hill Transit', held, lineEvidence(tables, held.lines, '20261228'), { ...base, verdict: 'unclear', lines: [] });
    expect(issue.title).toBe('Chapel Hill Transit: weekday trips would fall from 1,307 to 243. Real loss?');
    expect(issue.description).toContain('a refresh with allow `chapel-hill-transit:drop`');
    expect(issue.description).not.toMatch(/line-lost|these routes|the routes leave/);
  });

  it('names every check that held the feed, as each needs its own allow (CIV-8203)', () => {
    const held = heldFeedTargets({ flags: [red('a', 'line-lost', 'x (r10 not in the feed)'), red('a', 'day-lost', 'no route lines on Sunday now (Sunday 1 -> 0)')] })[0];
    const issue = feedWatchIssue('Agency A', held, ev, base);
    expect(issue.title).toBe('Agency A: 1 route would drop off the map. Real loss?');
    expect(issue.description).toContain('a refresh with allow `a:line-lost a:day-lost`');
  });

  it.each([
    ['drop', 'output would drop sharply against live data (lines 18 -> 11, Saturday departures 730 -> 407, Weekday departures 1369 -> 486)', 'weekday trips would fall from 1,369 to 486'],
    ['drop', 'output would drop sharply against live data (Saturday stopsServed 416 -> 0, Saturday departures 131 -> 0)', 'Saturday trips would fall from 131 to 0'],
    ['drop', 'output would drop sharply against live data (lines 32 -> 25)', 'routes would fall from 32 to 25'],
    ['drop', 'output would drop sharply against live data (stops 523 -> 327)', 'stops would fall from 523 to 327'],
    ['empty', 'live has 12 routes, the new output has none', 'routes would fall from 12 to 0'],
    ['mode-lost', 'loses tram (live bus, tram; new bus)', 'would lose tram'],
  ] as const)('reads what fell from the gate\'s %s message: %s', (flag, message, said) => {
    expect(whatFell([red('a', flag, message)])).toBe(said);
  });

  it('files no finding as Waiting on Ryan (CIV-5883)', () => {
    const verdicts: Finding[] = [base, { ...base, verdict: 'unclear' }, { ...base, verdict: 'publisher-error' },
      { ...base, verdict: 'publisher-error', email: { subject: 's', body: 'b' } }];
    for (const f of verdicts) expect(feedWatchIssue('Agency A', target, ev, f).state).not.toBe('Waiting on Ryan');
  });
});
