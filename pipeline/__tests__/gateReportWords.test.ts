import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyOverrides,
  buildGateReport,
  formatGateMarkdown,
  formatGateSummary,
  gateLevelLabel,
  parseGateOverrides,
  type GateFlag,
} from '../releaseDiff.js';
import { heldBack, type OnDemandFinding } from '../onDemandGate.js';

// The printed gate report says what happens (held, or publishes but wants a look) instead of
// red/yellow. The stored levels and who is held stay exactly as they were.
const flags: GateFlag[] = [
  { slug: 'tri-valley', flag: 'route-shift', level: 'yellow', message: 'one route shifted' },
  { slug: 'evansville', flag: 'drop', level: 'red', message: 'output dropped' },
  { slug: 'sct', flag: 'drop', level: 'red', message: 'output dropped' },
];
const result = applyOverrides(flags, parseGateOverrides(['--allow', 'sct:drop']));
const report = buildGateReport('run-1', 'publish-data-release', ['tri-valley', 'evansville', 'sct'], { allowDrop: false, allow: ['sct:drop'] }, result);

describe('gate report words', () => {
  it('holds the same agencies as before: stored levels drive blocked, not the printed words', () => {
    expect(result.blocked).toEqual(['evansville']);
    expect(report.blocked).toEqual(['evansville']);
    expect(report.flags.map(f => `${f.slug}:${f.level}`)).toEqual(['evansville:red', 'sct:red', 'tri-valley:yellow']);
  });

  it('prints held and publishes, look at it in the summary, with no red or yellow left', () => {
    const summary = formatGateSummary(report, { md: 'x.md', json: 'x.json' });
    expect(summary).toContain('3 agencies checked; flags: 1 held, 1 held allowed, 1 publishes, look at it.');
    expect(summary).toContain('  held evansville: drop - output dropped');
    expect(summary).toContain('  held (allowed) sct: drop - output dropped');
    expect(summary).toContain('  publishes, look at it tri-valley: route-shift - one route shifted');
    expect(summary).toContain('  Blocked: evansville');
    expect(summary).not.toMatch(/\bRED\b/);
    expect(summary).not.toMatch(/\byellow\b/i);
  });

  it('prints held and publishes, look at it in the markdown report', () => {
    const markdown = formatGateMarkdown(report);
    expect(markdown).toContain('## Held');
    expect(markdown).toContain('## Publishes, look at it');
    expect(markdown).toContain('| evansville | held | drop | output dropped |');
    expect(markdown).toContain('| sct | held (allowed) | drop | output dropped |');
    expect(markdown).toContain('| tri-valley | publishes, look at it | route-shift | one route shifted |');
    expect(markdown).not.toMatch(/## Red\b/);
    expect(markdown).not.toMatch(/\byellow\b/i);
  });

  it('labels the levels from the one shared words', () => {
    expect(gateLevelLabel('red')).toBe('held');
    expect(gateLevelLabel('yellow')).toBe('publishes, look at it');
  });

  it('holds the same on-demand services as before', () => {
    const findings: OnDemandFinding[] = [
      { slug: 'a', flag: 'stale-source', severity: 'yellow', detail: 'source checked long ago' },
      { slug: 'b', flag: 'invalid', severity: 'red', detail: 'no zones' },
      { slug: 'c', flag: 'invalid', severity: 'red', detail: 'no zones' },
    ];
    expect([...heldBack(findings, new Set(['c:invalid']))]).toEqual(['b']);
    expect(findings.map(f => gateLevelLabel(f.severity))).toEqual(['publishes, look at it', 'held', 'held']);
  });

  it('prints the on-demand findings through the shared label, not the old colour words', () => {
    for (const file of ['pipeline/publish-on-demand.ts', 'pipeline/check-on-demand-sources.ts']) {
      const source = readFileSync(resolve(file), 'utf8');
      expect(source, file).toContain('gateLevelLabel(f.severity)');
      expect(source, file).not.toContain(`'RED`);
    }
  });
});
