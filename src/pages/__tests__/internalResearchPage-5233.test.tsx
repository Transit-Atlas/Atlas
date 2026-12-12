import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InternalResearchPage from '../InternalResearchPage';
import { RESEARCH_ROW_COLUMNS } from '../../components/ResearchTile';
import type { ResearchIndexResponse } from '../../../shared/internalResearch';

// CIV-5233 (Ryan: "should this be in the same card design as the research cards on the homepage"): each write-up is the
// homepage's research tile, in the research row's columns, not a table. CIV-5232: Editorial's rows only.
const DATA: ResearchIndexResponse = {
  rows: [
    { source: 'editorial', date: '2026-11-14', title: 'Wait bands', href: 'https://github.com/x/research/wait-bands/README.md', path: 'wait-bands/README.md', kind: 'Studies', status: null, summary: 'The share of route-km in each wait band.' },
    { source: 'editorial', date: '2026-12-01', title: 'Frequent service story', href: 'https://github.com/x/research/f.md', path: 'f.md', kind: 'Story research', status: null, summary: '' },
  ],
  missing: [],
};

afterEach(() => vi.unstubAllGlobals());

describe('/internal Research shows research tiles (CIV-5233)', () => {
  it('draws each write-up as a research tile, newest first, opening on GitHub in a new tab; no table', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => DATA })));
    const { container } = render(<InternalResearchPage />);
    const first = await screen.findByText(/^Frequent service story$/i);
    expect(container.querySelector('table')).toBeNull();
    const tiles = [...container.querySelectorAll('a')].filter(a => a.href.startsWith('https://github.com/'));
    expect(tiles.map(a => a.textContent)).toEqual([expect.stringMatching(/Frequent service story/i), expect.stringMatching(/Wait bands/i)]);
    for (const a of tiles) expect(a).toHaveAttribute('target', '_blank');
    expect(first.closest('a')!.parentElement!.className).toContain(RESEARCH_ROW_COLUMNS);
  });
});
