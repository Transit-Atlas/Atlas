import { describe, expect, it } from 'vitest';
import { EDITORIAL_RESEARCH_BASE, newestFirst, parseEditorialIndex, statusLine, storyLinks, titleNote } from '../internalResearch';

/** CIV-5123: the /internal Research page's rows come from the Editorial index's own shape, not a hand-typed list (CIV-5232: Editorial only). */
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

  it('takes the index note off a title and keeps it as the row\'s form (CIV-5233)', () => {
    expect(titleNote('Airports (story, CIV-1550)')).toEqual({ title: 'Airports', form: 'Story' });
    expect(titleNote('What Frequent Means (story and dataset)')).toEqual({ title: 'What Frequent Means', form: 'Story and dataset' });
    expect(titleNote('Frequent service (story, CIV-1170, CIV-1179)')).toEqual({ title: 'Frequent service', form: 'Story' });
    expect(titleNote('Bus lanes (2019 study)')).toEqual({ title: 'Bus lanes (2019 study)' });
  });

  it('takes a write-up’s Status line up to its first bracket or sentence end', () => {
    expect(statusLine('# T\n\n**Status:** decided (Ryan picked 1)\n')).toBe('decided');
    expect(statusLine('Status: complete. Scope is Atlas agencies.')).toBe('complete');
    expect(statusLine('# No status here')).toBeNull();
  });

  it('lists newest first, undated last', () => {
    const base = parseEditorialIndex(EDITORIAL)[0];
    const rows = newestFirst([{ ...base, date: '2026-09-26' }, { ...base, date: null, title: 'x' }, { ...base, date: '2026-12-11' }]);
    expect(rows.map(r => r.date)).toEqual(['2026-12-11', '2026-09-26', null]);
  });
});

// CIV-5749 (Ryan: "why does opening airports here open github like when i click it instead of the actual story"): a public
// story with a page on the site opens it; a row with none keeps its write-up.
describe('storyLinks (CIV-5749)', () => {
  const rows = [
    { title: 'Airports', href: 'https://github.com/Transit-Atlas/Atlas-Airports' },
    { title: 'What Counts as Late', href: `${EDITORIAL_RESEARCH_BASE}late.md` },
  ];
  it('opens the story page when a story names the entry, matched without regard to case', () => {
    const out = storyLinks(rows, [{ href: '/research/airports/story', research: 'airports' }, { href: '/research/night' }]);
    expect(out[0]).toMatchObject({ href: '/research/airports/story', story: true });
    expect(out[1]).toMatchObject({ href: `${EDITORIAL_RESEARCH_BASE}late.md`, story: false });
  });
  it('never sends a story with a page to GitHub', () => {
    const out = storyLinks(rows, [{ href: '/research/airports/story', research: 'Airports' }, { href: '/research/late', research: 'What Counts as Late' }]);
    expect(out.every(r => r.story && !/^https?:/.test(r.href))).toBe(true);
  });
});
