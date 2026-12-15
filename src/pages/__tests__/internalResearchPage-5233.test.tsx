import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InternalResearchPage from '../InternalResearchPage';
import { RESEARCH_ROW_COLUMNS } from '../../components/ResearchTile';
import { PUBLIC_RESEARCH_SECTION, type ResearchIndexResponse } from '../../../shared/internalResearch';

// CIV-5749: no row title matches a draft's research entry, so every tile here opens GitHub whether or not Atlas-Editorial's
// drafts are checked out (a match opens the story instead).
// CIV-5233 (Ryan: "should this be in the same card design as the research cards on the homepage"): each write-up is the
// homepage's research tile, in the research row's columns, not a table. CIV-5232: Editorial's rows only.
const DATA: ResearchIndexResponse = {
  rows: [
    { source: 'editorial', date: '2026-11-14', title: 'Wait bands (data)', href: 'https://github.com/x/research/wait-bands/README.md', path: 'wait-bands/README.md', kind: PUBLIC_RESEARCH_SECTION, status: null, summary: 'The share of route-km in each wait band.' },
    { source: 'editorial', date: '2026-12-01', title: 'Frequent service story', href: 'https://github.com/x/research/f.md', path: 'f.md', kind: PUBLIC_RESEARCH_SECTION, status: null, summary: '' },
    { source: 'editorial', date: '2026-12-05', title: 'TriMet and King County Metro history archives', href: 'https://github.com/x/research/tk.md', path: 'tk.md', kind: 'Studies', status: null, summary: 'archive feasibility' },
  ],
  missing: [],
};

afterEach(() => vi.unstubAllGlobals());

describe('/internal Research shows research tiles (CIV-5233)', () => {
  it('draws each public story or dataset as a research tile, newest first, and nothing else from the index (Ryan: "how is trimet and kcm history archives (civ 1485) a public story"); opening on GitHub in a new tab; no table', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => DATA })));
    const { container } = render(<InternalResearchPage />);
    const first = await screen.findByText(/^Frequent service story$/i);
    expect(container.querySelector('table')).toBeNull();
    const tiles = [...container.querySelectorAll('a')].filter(a => a.href.startsWith('https://github.com/'));
    expect(tiles.map(a => a.textContent)).toEqual([expect.stringMatching(/Frequent service story/i), expect.stringMatching(/Wait bands/i)]);
    for (const a of tiles) expect(a).toHaveAttribute('target', '_blank');
    expect(first.closest('a')!.parentElement!.className).toContain(RESEARCH_ROW_COLUMNS);
    expect(screen.queryByText(/TriMet and King County/i)).toBeNull();
  });
});
