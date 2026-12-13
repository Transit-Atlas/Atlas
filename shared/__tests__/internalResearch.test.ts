import { describe, expect, it } from 'vitest';
import { EDITORIAL_RESEARCH_BASE, INTERNAL_STUDIES_BASE, newestFirst, parseEditorialIndex, parseInternalIndex, statusLine } from '../internalResearch';

/** CIV-5123: the /internal Research page's rows come from the two indexes' own shapes, not a hand-typed list. */
const INTERNAL = `# Atlas test write-ups

| Date | Write-up | Kind | Question | Outcome | Linear |
|---|---|---|---|---|---|
| 2026-09-26 | [Route accuracy spot check](2026-09-26-route-accuracy-spot-check.md) | Decision read | Do they match? | 80 of 80 routes passed | — |
| 2026-12-11 | [Model rounds](2026-12-11-civ-4963-model-rounds/README.md) | MCP round | Which model? | **Opus** 82% | CIV-4963 |
`;

const EDITORIAL = `# Atlas research

Intro with a [link](TEMPLATE.md).

## Studies

- [Fare discounts](fare-discounts-2026-10/README.md): reduced-fare programs for 549 agencies (CIV-48).
- [Wait bands](wait-bands-2026-11/README.md): the share of route-km in each wait band, on release \`r\` (CIV-1188, 2026-11-14).
- [Old one](archive/x-2026-09-29/): superseded by the 2026-09-30 inventory.

## Story research

- **Frequent service story (CIV-1170)**
  - [Countdown stops](civ1170-countdown-2026-11-14.md), [second pass](civ1170-pass2.md)
- **Airport story (CIV-1550)**: moved to [Atlas-Airports](https://github.com/Transit-Atlas/Atlas-Airports) (CIV-5007, 2026-12-10).
`;

describe('Research index rows (CIV-5123)', () => {
  it('reads each Internal table row: date, write-up link, kind and outcome', () => {
    const rows = parseInternalIndex(INTERNAL);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      date: '2026-12-11', title: 'Model rounds', kind: 'MCP round', summary: 'Opus 82%',
      href: `${INTERNAL_STUDIES_BASE}2026-12-11-civ-4963-model-rounds/README.md`,
    });
  });

  it('reads each Editorial bullet under its section, with the date it closes with, else its path', () => {
    const rows = parseEditorialIndex(EDITORIAL);
    expect(rows.map(r => [r.title, r.kind, r.date])).toEqual([
      ['Fare discounts', 'Studies', '2026-10'],
      ['Wait bands', 'Studies', '2026-11-14'],
      ['Old one', 'Studies', '2026-09-29'],
      ['Frequent service story (CIV-1170)', 'Story research', '2026-11-14'],
      ['Airport story (CIV-1550)', 'Story research', '2026-12-10'],
    ]);
    expect(rows[0].href).toBe(`${EDITORIAL_RESEARCH_BASE}fare-discounts-2026-10/README.md`);
    // A folder opens as a tree; a story group opens its first link; an outside link stays as it is.
    expect(rows[2].href).toContain('/tree/main/research/archive/x-2026-09-29/');
    expect(rows[3].href).toBe(`${EDITORIAL_RESEARCH_BASE}civ1170-countdown-2026-11-14.md`);
    expect(rows[4].href).toBe('https://github.com/Transit-Atlas/Atlas-Airports');
    expect(rows[1].summary).toBe('the share of route-km in each wait band, on release r (CIV-1188, 2026-11-14).');
  });

  it('takes a write-up’s Status line up to its first bracket or sentence end', () => {
    expect(statusLine('# T\n\n**Status:** decided (Ryan picked 1)\n')).toBe('decided');
    expect(statusLine('Status: complete. Scope is Atlas agencies.')).toBe('complete');
    expect(statusLine('# No status here')).toBeNull();
  });

  it('lists newest first, undated last', () => {
    const rows = newestFirst([...parseInternalIndex(INTERNAL), { ...parseInternalIndex(INTERNAL)[0], date: null, title: 'x' }]);
    expect(rows.map(r => r.date)).toEqual(['2026-12-11', '2026-09-26', null]);
  });
});

// CIV-5232 (Ryan: "i meant just editorial and like data research not internal"): the page lists Atlas-Editorial's rows only.
describe('the Research page lists editorial and data research only (CIV-5232)', () => {
  it('leaves out Atlas-Internal studies', async () => {
    const { pageRows } = await import('../internalResearch');
    const row = (source: 'internal' | 'editorial', date: string) => ({ source, date, title: date, href: '', path: date, kind: 'k', status: null, summary: '' });
    expect(pageRows([row('internal', '2026-12-10'), row('editorial', '2026-12-01'), row('editorial', '2026-12-05')]).map(r => r.date)).toEqual(['2026-12-05', '2026-12-01']);
  });
});
