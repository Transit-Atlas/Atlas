import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, Link } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScrollToTop from '../ScrollToTop';
import { PageTitle } from '../ui/PageTitle';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Page({ heading, to, link }: { heading: string; to: string; link: string }) {
  return (
    <main>
      <PageTitle>{heading}</PageTitle>
      <Link to={to}>{link}</Link>
    </main>
  );
}

function App({ initial = '/' }: { initial?: string }) {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Page heading="Map page" to="/about" link="Go to about" />} />
        <Route path="/about" element={<Page heading="About Atlas" to="/about#part" link="Go to part" />} />
      </Routes>
    </MemoryRouter>
  );
}

// CIV-6113 (was CIV-1619 scroll only): a move inside the site scrolls to the top and puts focus on the new
// page's main heading; the first load and a same-page #hash move are left alone.
describe('ScrollToTop focus (CIV-6113)', () => {
  it('does not take focus on the first load', () => {
    render(<App />);
    expect(document.activeElement).toBe(document.body);
  });

  it('focuses the new page heading after a move inside the site', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Go to about' }));
    const heading = screen.getByRole('heading', { name: 'About Atlas', level: 1 });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(heading);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('leaves focus and scroll alone for a same-page hash move', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<App initial="/about" />);
    fireEvent.click(screen.getByRole('link', { name: 'Go to part' }));
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { name: 'About Atlas', level: 1 }));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
