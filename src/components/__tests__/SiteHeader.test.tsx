import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import SiteHeader, { MAIN_CONTENT_ID } from '../SiteHeader';
import { SKIP_TO_CONTENT } from '../../../shared/noticeCopy';
import ModeTag from '../ModeTag';
import { INTERNAL_GROUPS, INTERNAL_HEADER_LINKS } from '../../../shared/internalPages';
import { ANALYTICS_PATH, BUILD_STATS_PATH, LIVE_PATH, MCP_DOCS_PATH, STUDIO_PATH } from '../../../shared/rules/paths';

describe('SiteHeader on phones (CIV-1301)', () => {
  it('hides Docs below the sm breakpoint, so the other links fit on one line; it stays in the footer', () => {
    render(<SiteHeader />);
    const docs = screen.getByRole('link', { name: 'Docs' });
    expect(docs.className.split(/\s+/)).toEqual(expect.arrayContaining(['hidden', 'sm:inline']));
    for (const name of [/Research/, /Studio/, /Go to Atlas/]) {
      const link = screen.queryByRole('link', { name });
      if (link) expect(link.className.split(/\s+/), String(name)).not.toContain('hidden');
    }
    expect(screen.getByRole('link', { name: /Go to Atlas/ })).toHaveAttribute('href', '/');
  });

  it('has no Agencies link; Agencies is in the footer (CIV-1771)', () => {
    render(<SiteHeader />);
    expect(screen.queryByRole('link', { name: /Agencies/ })).toBeNull();
  });
});

// CIV-6113: the skip link is the header's first link, hidden until focused, pointing at the page shell's main.
describe('skip link (CIV-6113)', () => {
  it('links past the header to the main content, shown only on focus', () => {
    render(<SiteHeader />);
    const skip = screen.getByRole('link', { name: SKIP_TO_CONTENT });
    expect(skip).toHaveAttribute('href', `#${MAIN_CONTENT_ID}`);
    expect(skip.className.split(/\s+/)).toEqual(expect.arrayContaining(['absolute', 'h-px', 'w-px', 'focus:h-auto', 'focus:w-auto']));
  });
});

describe('internal links (CIV-1872)', () => {
  it('puts the local-only links in their own nav, in the order Ryan gave (CIV-6890), and keeps Studio out of the public one', () => {
    render(<SiteHeader />);
    const internal = screen.getByRole('navigation', { name: 'Internal pages' });
    expect([...internal.querySelectorAll('a')].map(a => a.textContent?.replace(/\s*→$/, ''))).toEqual(['Studio', 'Live', 'Analytics', 'Build', 'MCP']);
    expect([...internal.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([STUDIO_PATH, LIVE_PATH, ANALYTICS_PATH, BUILD_STATS_PATH, MCP_DOCS_PATH]);
    expect(screen.getByRole('navigation', { name: 'Site navigation' }).textContent).not.toMatch(/Studio|Status/);
    expect(screen.getAllByRole('link', { name: /Go to Atlas/ })).toHaveLength(1);
    // The row carries the word Internal on the left, in the pale selected tint (never a dark fill).
    expect(internal.firstElementChild?.textContent).toBe('Internal');
    expect(internal.className).toContain('bg-[var(--control-active-bg)]');
  });

  it('lists every internal page once on the home page, and the header links are among them, or Live (the main map, not an internal page)', () => {
    const pages = INTERNAL_GROUPS.flatMap(g => g.pages);
    const paths = pages.map(p => p.path);
    expect(new Set(pages.map(p => p.title)).size).toBe(pages.length);
    for (const link of INTERNAL_HEADER_LINKS.filter(l => l.path !== LIVE_PATH)) expect(paths).toContain(link.path);
  });

  // #1737: the Internal tag is plain text inside the logo's link, so the whole logo goes to About.
  it('leaves the Internal tag as plain text in the logo', () => {
    render(<MemoryRouter><ModeTag word="Internal" /></MemoryRouter>);
    expect(screen.getByText('Internal')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
