import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DIAGNOSTICS_PERFORMANCE_COPY as C } from '../../../shared/diagnosticsPerformanceCopy';

vi.mock('../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [], agenciesLoadState: 'loading' }) }));
const { default: DiagnosticsPerformancePage } = await import('../DiagnosticsPerformancePage');

// CIV-5806 (Ryan, 2026-12-14, "should we redesign this too using this look at the top", picked "1"): the three Core Web
// Vitals as the shared tiles on top, Time to first byte and First contentful paint below, the full table still under them.
describe('Load measurements tiles', () => {
  it('shows the five measurements as tiles in order, above the table', () => {
    const { container } = render(<MemoryRouter><DiagnosticsPerformancePage /></MemoryRouter>);
    const tiles = [...container.querySelectorAll('figure')].map(f => f.querySelector('figcaption')?.textContent);
    expect(tiles).toEqual([C.metrics.lcp, C.metrics.inp, C.metrics.cls, C.metrics.ttfb, C.metrics.fcp]);
    expect(container.querySelector('figure')!.compareDocumentPosition(container.querySelector('table')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
