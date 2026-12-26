import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardRowFieldCounts, compareSides, diffAgencyRows, diffGate, EMPTY_WARNING, EXAMPLES_PER_KIND, readSide, renderSummary, type Diff } from '../audit/compare-dry-runs.js';
import { LOAD_NORMALIZED_KEY, normalizeAgencyCollection } from '../audit/normalize-agency-json.js';

const row = (over: Record<string, unknown> = {}) => ({ properties: {
  routeId: '20', routeShortName: '20', day: 'Weekday', directionId: 0, headsign: 'Kennedy Plaza',
  tier: '15', departuresInDay: 57, nightService: false, nightService30: false, nightService60: false, nightService90: false,
  stopHeadways: { a: 15, b: 15 }, stopTiers: { a: '15', b: '15' }, ...over,
} });

describe('compare-dry-runs (CIV-3951)', () => {
  it('reads each kind off a route row', () => {
    const diffs = diffAgencyRows('ripta', [row()], [row({ tier: '30', departuresInDay: 24, nightService30: true, stopHeadways: { a: 15, b: 30 } })]);
    expect(diffs.map(d => [d.kind, d.what, d.base, d.change])).toEqual([
      ['trip counts', 'departures in the day', '57', '24'],
      ['night values', 'nightService30', 'false', 'true'],
      ['stop figures', 'stop figure', '15', '30'],
      ['card rows', 'tier', 'tier 15', 'tier 30'],
    ]);
  });

  it('counts a row gained or lost as a map change, and an unchanged row as nothing', () => {
    expect(diffAgencyRows('x', [row()], [row()])).toEqual([]);
    const lost = diffAgencyRows('x', [row(), row({ routeId: '21', routeShortName: '21' })], [row()]);
    expect(lost).toEqual([expect.objectContaining({ kind: 'map colours', what: 'row', change: 'none' })]);
  });

  it('CIV-4009: two rows sharing a headsign pair by their origin, not their order', () => {
    const shared = 'Kennedy Plaza via Elmwood Ave';
    const airport = row({ headsign: shared, routeVariant: 'from Airport', stopHeadways: { a: 40 }, stopTiers: { a: '60' } });
    const warwick = row({ headsign: shared, routeVariant: 'from Warwick Mall', stopHeadways: { w: 30 }, stopTiers: { w: '30' } });
    // The change lists the rows in the other order: nothing changed, so nothing is reported.
    expect(diffAgencyRows('ripta', [airport, warwick], [warwick, airport])).toEqual([]);
    // A new origin row sharing the headsign is a row gained; the existing rows' stop figures stay paired.
    const newer = row({ headsign: shared, routeVariant: 'from CCRI', stopHeadways: { c: 60 }, stopTiers: { c: '60' } });
    const diffs = diffAgencyRows('ripta', [airport], [newer, airport]);
    expect(diffs.map(d => [d.kind, d.what, d.base])).toEqual([['map colours', 'row', 'none']]);
  });

  it('CIV-4009: a row whose card structure changed is a card rows change, one line naming the fields', () => {
    const base = row({ stretchRole: 'main', stretchNamedRow: false, pieceReadings: [{ from: 'a', h: 15 }] });
    const change = row({ stretchRole: 'tail', stretchNamedRow: true, pieceReadings: [{ from: 'a', h: 15 }, { from: 'b', h: 30 }] });
    const diffs = diffAgencyRows('go', [base], [change]);
    expect(diffs.map(d => [d.kind, d.what])).toEqual([['card rows', 'pieceReadings, stretchNamedRow, stretchRole']]);
    // Fields another kind already reports are not repeated here.
    expect(diffAgencyRows('go', [row()], [row({ departuresInDay: 24 })]).map(d => d.kind)).toEqual(['trip counts']);
  });

  it("CIV-6782: a stop's figure is named by the row it was read from, not a few-trip row that repeats it (Kingston 2)", () => {
    const few = (stops: unknown) => row({ headsign: 'Bus Terminal', headway: null, tier: 'span', stopHeadways: stops });
    const main = row({ headsign: 'Train Station', headway: 30, tier: '30', stopHeadways: { a: 30, b: 30 } });
    const stops = (b: ReturnType<typeof row>[], c: ReturnType<typeof row>[]) => diffAgencyRows('kingston', b, c).filter(d => d.kind === 'stop figures').map(d => d.where.split(' to ')[1]);
    expect(stops([few({})], [few({ a: 30 }), main])).toEqual(['Train Station, stop a']);
    // A stop where the two rows' figures differ, or no other row: its own name stays.
    expect(stops([few({})], [few({ a: 60 }), main])).toEqual(['Bus Terminal, stop a']);
    expect(stops([few({})], [few({ a: 30 })])).toEqual(['Bus Terminal, stop a']);
  });

  it('CIV-3943: counts each changed card-row field across rows, most first, and prints the tally', () => {
    const row = (what: string): Diff => ({ kind: 'card rows', slug: 'ttc', where: 'r', what, base: '', change: '' });
    const diffs = [row('stopPeriodCoverageHeadways'), row('stretchRole, stopPeriodCoverageHeadways'), row('stretchRole'), row('stopPeriodCoverageHeadways')];
    expect(cardRowFieldCounts(diffs)).toEqual([['stopPeriodCoverageHeadways', 3], ['stretchRole', 2]]);
    expect(renderSummary(diffs, { compared: 1 })).toContain('Fields: stopPeriodCoverageHeadways 3, stretchRole 2');
  });

  it('CIV-7034: a changed Shared stretch line is its own kind, once per direction and period, with both readings', () => {
    const side = (line: unknown) => ['Downtown', 'Airport'].map(headsign => row({ headsign, directionReading: { pmPeak: line, evening: null } }));
    const diffs = diffAgencyRows('octranspo', side({ headway: 15 }), side({ headway: 30 }));
    expect(diffs).toEqual([{ kind: 'shared stretch lines', slug: 'octranspo', where: '20 Weekday dir 0 to Downtown', what: 'pmPeak', base: '{"headway":15}', change: '{"headway":30}' }]);
    expect(renderSummary(diffs, { compared: 1 })).toContain('| shared stretch lines | 1 | 1 |');
  });

  it('reads gate verdicts and flag levels', () => {
    const diffs = diffGate(
      { report: { agencies: [{ slug: 'stl', status: 'processed' }] }, flags: [{ slug: 'ttc', flag: 'drop', level: 'yellow' }] },
      { report: { agencies: [{ slug: 'stl', status: 'refused', reason: 'drop' }] }, flags: [{ slug: 'ttc', flag: 'drop', level: 'red', message: '30% fewer routes' }] },
    );
    expect(diffs.map(d => [d.slug, d.where, d.base, d.change])).toEqual([
      ['stl', 'dry-run verdict', 'processed', 'refused: drop'],
      ['ttc', 'gate flag drop', 'yellow:', 'red: 30% fewer routes'],
    ]);
  });

  it('leads with the agencies changed outside the target and keeps 20 examples per kind', () => {
    const diffs: Diff[] = [
      ...Array.from({ length: 25 }, (_, i) => ({ kind: 'map colours' as const, slug: 'ripta', where: `r${i}`, what: 'tier', base: '15', change: '30' })),
      { kind: 'map colours', slug: 'ttc', where: 'r', what: 'tier', base: '15', change: '30' },
    ];
    const md = renderSummary(diffs, { target: ['ripta'], compared: 2 });
    expect(md.split('\n')[2]).toBe('**1 agency changed outside the target** (ripta); 1 of 1 target agency changed. 2 agencies compared.');
    expect(md).toContain('| map colours | 2 | 26 |');
    const examples = md.split('### Map colours')[1].split('\n').filter(l => l.startsWith('| ttc') || l.startsWith('| ripta'));
    expect(examples).toHaveLength(EXAMPLES_PER_KIND);
    expect(examples[0]).toMatch(/^\| ttc \|/);
  });

  it('reads two downloaded sides from disk', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmp-dry-'));
    const side = (name: string, tier: string) => {
      const dir = join(root, name);
      mkdirSync(join(dir, 'agencies'), { recursive: true });
      mkdirSync(join(dir, 'report', 'derived-reprocess'), { recursive: true });
      mkdirSync(join(dir, 'report', 'release-diff'), { recursive: true });
      writeFileSync(join(dir, 'agencies', 'ripta.json'), JSON.stringify({ features: [row({ tier })] }));
      writeFileSync(join(dir, 'report', 'derived-reprocess', 'report.json'), JSON.stringify({ agencies: [{ slug: 'ripta', status: 'processed' }] }));
      writeFileSync(join(dir, 'report', 'release-diff', 'ripta.json'), JSON.stringify({ flags: [] }));
      return dir;
    };
    const { diffs, compared, notes } = compareSides(readSide(side('base', '15')), readSide(side('change', '30')));
    expect(compared).toBe(1);
    expect(diffs.map(d => d.kind)).toEqual(['card rows']);
    expect(notes[0]).toMatch(/no period-figures\.json/);
  });

  // CIV-4357: the stops-meta files ride in the agency JSON artifact's stops-meta/ folder; the compare counts each stop's
  // direction tag added, dropped or flipped, and never reads a stops-meta file as an agency's route file.
  it('CIV-4357: counts stop direction tags added, dropped and flipped from the stops-meta files', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmp-dry-dir-'));
    const side = (name: string, stops: Array<{ id: string; direction?: string }>) => {
      const dir = join(root, name);
      mkdirSync(join(dir, 'agencies', 'stops-meta'), { recursive: true });
      writeFileSync(join(dir, 'agencies', 'ripta.json'), JSON.stringify({ features: [row({ tier: '15' })] }));
      writeFileSync(join(dir, 'agencies', 'stops-meta', 'ripta-stops-meta.json'), JSON.stringify({ stops }));
      return readSide(dir);
    };
    const base = side('base', [{ id: 'a', direction: 'Northbound' }, { id: 'b' }, { id: 'c', direction: 'Eastbound' }, { id: 'd', direction: 'Westbound' }]);
    const change = side('change', [{ id: 'a' }, { id: 'b', direction: 'Southbound' }, { id: 'c', direction: 'Westbound' }, { id: 'd', direction: 'Westbound' }]);
    expect([...base.agencies.keys()]).toEqual(['ripta']);
    const { diffs, compared } = compareSides(base, change);
    expect(compared).toBe(1);
    expect(diffs.map(d => [d.kind, d.where, d.what, d.base, d.change])).toEqual([
      ['stop directions', 'stop a', 'tag dropped', 'Northbound', '-'],
      ['stop directions', 'stop b', 'tag added', '-', 'Southbound'],
      ['stop directions', 'stop c', 'tag flipped', 'Eastbound', 'Westbound'],
    ]);
  });

  it('CIV-4357: says so when a side has no stops-meta files', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmp-dry-nodir-'));
    const { notes } = compareSides(agencySide(root, 'base', { features: [row({})] }), agencySide(root, 'change', { features: [row({})] }));
    expect(notes.join(' ')).toMatch(/stop direction tags were not compared/);
  });

  // CIV-4240: load-time stamps (normalizeRouteFilterFeatures) never reach the agency JSON, so each side stamps its own
  // copies with its own code; the compare must read those as they are, or a change to a stamp reads as no change.
  const agencySide = (root: string, name: string, fc: Record<string, unknown>) => {
    const dir = join(root, name);
    mkdirSync(join(dir, 'agencies'), { recursive: true });
    writeFileSync(join(dir, 'agencies', 'ripta.json'), JSON.stringify(fc));
    return readSide(dir);
  };

  it('CIV-4240: a stamp only one side\'s code makes shows, and a side\'s own stamps are not redone', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmp-dry-stamp-'));
    // The base's code left the row unstamped; the change's code stamped it. Both were stamped by their own side.
    const base = agencySide(root, 'base', { [LOAD_NORMALIZED_KEY]: true, features: [row({ maxGapByPeriod: { am: 20 } })] });
    const change = agencySide(root, 'change', { [LOAD_NORMALIZED_KEY]: true, features: [row({ maxGapByPeriod: { am: 20 }, periodCoverageHeadway: { am: 20 } })] });
    const { diffs, notes } = compareSides(base, change);
    expect(diffs.map(d => [d.kind, d.what])).toEqual([['card rows', 'periodCoverageHeadway']]);
    expect(notes.join(' ')).not.toMatch(/unstamped/);
  });

  it('CIV-4240: an unstamped side (built before the script) is stamped by the compare, with a warning', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmp-dry-raw-'));
    const base = agencySide(root, 'base', { features: [row({ maxGapByPeriod: { am: 20 } })] });
    // The change side stamped by the same code as this compare, as a change touching no stamp would be.
    const stamped: Record<string, unknown> = { features: [row({ maxGapByPeriod: { am: 20 } })] };
    normalizeAgencyCollection(stamped);
    const change = agencySide(root, 'change', stamped);
    const { diffs, notes } = compareSides(base, change);
    expect(diffs).toEqual([]);
    expect(notes.filter(x => /unstamped/.test(x))).toEqual([expect.stringMatching(/^\*\*Warning:\*\* 1 agency file on the base side came unstamped/)]);
  });

  it('CIV-4240: stamping marks the file and leaves a marked one alone', () => {
    const fc: Record<string, unknown> = { features: [row({ maxGapByPeriod: { am: 20 } })] };
    expect(normalizeAgencyCollection(fc)).toBe(true);
    expect(fc[LOAD_NORMALIZED_KEY]).toBe(true);
    expect((fc.features as Array<{ properties: Record<string, unknown> }>)[0].properties.periodCoverageHeadway).toEqual({ am: 20 });
    expect(normalizeAgencyCollection(fc)).toBe(false);
  });

  it('reads the reprocess report, not the MCP report beside it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cmp-dry-mcp-'));
    // mcp-release sorts before z/, so a first-match read would take the MCP's report.
    mkdirSync(join(dir, 'mcp-release'), { recursive: true });
    mkdirSync(join(dir, 'z', 'derived-reprocess'), { recursive: true });
    writeFileSync(join(dir, 'mcp-release', 'report.json'), JSON.stringify({ mcp: true }));
    writeFileSync(join(dir, 'z', 'derived-reprocess', 'report.json'), JSON.stringify({ agencies: [{ slug: 'ripta', status: 'processed' }] }));
    expect(readSide(dir).report).toEqual({ agencies: [{ slug: 'ripta', status: 'processed' }] });
  });

  it('names the base and the other items the change carries first (CIV-7099)', () => {
    expect(renderSummary([], { compared: 1, header: 'Base `abc`. Other items: CIV-2.' }).split('\n').slice(0, 3)).toEqual(['## Change against its base on main', '', '**Base `abc`. Other items: CIV-2.**']);
  });
  it('warns first when no agency was compared (report artifacts only)', () => {
    const md = renderSummary([], { compared: 0 });
    expect(md.split('\n')[2]).toBe(`> **${EMPTY_WARNING}**`);
  });

  // CIV-4437: the stop-edges files ride in the agency JSON artifact's stop-edges/ folder; the compare counts the entries added,
  // dropped and changed per stop, reports route-file and stop-edges sizes, and never reads a stop-edges file as a route file.
  it('CIV-4437: counts stop-edges entries and reports the sizes of the route files and the stop-edges files', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmp-dry-edges-'));
    const side = (name: string, edges: Record<string, Record<string, Record<string, number[]>>>) => {
      const dir = join(root, name);
      mkdirSync(join(dir, 'agencies', 'stop-edges'), { recursive: true });
      writeFileSync(join(dir, 'agencies', 'ripta.json'), JSON.stringify({ features: [row({ tier: '15' })] }));
      writeFileSync(join(dir, 'agencies', 'stop-edges', 'ripta-stop-edges.json'), JSON.stringify({ version: 1, edges }));
      return readSide(dir);
    };
    const base = side('base', { a: { r1: { late: [1, 2, 3] } }, b: { r1: { late: [5, 6, 2] } } });
    const change = side('change', { a: { r1: { late: [1, 2, 3] } }, b: { r1: { late: [5, 7, 2] } }, c: { r1: { late: [9, 9, 1] } } });
    expect([...base.agencies.keys()]).toEqual(['ripta']);
    const { diffs, sizes } = compareSides(base, change);
    expect(diffs.filter(d => d.kind === 'stop edges').map(d => [d.where, d.change])).toEqual([['stop b', '1 (1 changed)'], ['stop c', '1 (1 added)']]);
    expect(sizes.some(l => l.startsWith('Route files (the map download): raw'))).toBe(true);
    expect(sizes.some(l => l.startsWith('Stop-edges files') && l.includes('gzip'))).toBe(true);
    expect(renderSummary(diffs, { compared: 1, sizes })).toContain('### Sizes (CIV-4437)');
  });
});
