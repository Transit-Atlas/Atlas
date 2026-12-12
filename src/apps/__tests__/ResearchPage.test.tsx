import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ResearchPage from '../ResearchPage';

// CIV-5082: drafts load from the Atlas-Editorial checkout, which CI doesn't have: one stand-in draft, as a story's index.ts gives it.
vi.mock('virtual:research-drafts', () => ({
  RESEARCH_EDITORIAL_DRAFTS: [{ order: 1, href: '/research/airports/story', Icon: () => null, kind: 'Story', title: 'Is there a bus when you land?', Component: () => null, index: { line: 'A stand-in line.', date: '2026-11-14' } }],
  EDITORIAL_DRAFTS_MISSING: false,
}));

describe('the Research page (CIV-1550, CIV-5082)', () => {
  it('lists each draft with a Draft tag and its kind, and no "Every Study" list (CIV-5122, Ryan picked 1: remove it)', () => {
    render(<MemoryRouter><ResearchPage /></MemoryRouter>);
    const cards = screen.getAllByRole('link');
    const draft = cards.filter(link => /Is there a bus when you land\?/.test(link.textContent ?? ''));
    expect(draft).toHaveLength(1);
    expect(draft[0]).toHaveAttribute('href', '/research/airports/story');
    expect(draft[0]).toHaveTextContent(/^DraftStory/);
    expect(screen.queryByText('A stand-in line.')).toBeNull();
    expect(screen.queryByText(/Every Study/i)).toBeNull();
  });
});
