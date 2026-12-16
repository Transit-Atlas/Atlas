import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import PageShell, { HEADER_COLUMN } from '../PageShell';
import { SKIP_TO_CONTENT } from '../../../../shared/noticeCopy';

const SRC = join(__dirname, '../../..');

// CIV-1708 (Ryan, 2026-11-15: "on the for transit planners page the header doesnt float"): the shared page shell
// always pins the site header to the top, so it stays put while scrolling on every standalone page.
describe('shared page header stays at the top', () => {
  for (const variant of ['docs', 'wide'] as const) {
    it(`pins the site header (${variant})`, () => {
      const { container } = render(<PageShell variant={variant}><p>Body</p></PageShell>);
      const pin = container.querySelector('[data-page-header]');
      expect(pin).not.toBeNull();
      expect(pin!.className).toMatch(/\bsticky\b/);
      expect(pin!.className).toMatch(/\btop-0\b/);
      expect(pin!.querySelector('header')).not.toBeNull();
    });
  }
});

// CIV-4614 (Ryan: "The header/menu bar should be the same code on all pages so how the fuck is it wider on this one"):
// the header sits in its own row at one width and gutter, whatever width or gutter the page body uses.
describe('the site header is the same width on every page (CIV-4614)', () => {
  const headerColumn = (el: HTMLElement) => el.querySelector('[data-page-header] > div')!.className;
  it('takes no width from the page: every variant and body width gives the /internal header column', () => {
    const internal = headerColumn(render(<PageShell variant="wide"><p>Body</p></PageShell>).container);
    expect(internal).toBe(HEADER_COLUMN);
    for (const props of [{ variant: 'docs' as const }, { variant: 'wide' as const, maxWidth: 'max-w-[1600px]' }, { variant: 'wide' as const, maxWidth: 'max-w-screen-2xl' }]) {
      expect(headerColumn(render(<PageShell {...props}><p>Body</p></PageShell>).container)).toBe(internal);
    }
  });

  it('only the page shell renders the site header, so no page can give it its own width', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx$/.test(f) && !f.includes('__tests__'));
    const users = files.filter(f => /<SiteHeader\b/.test(readFileSync(join(SRC, f), 'utf8')));
    expect(users.map(f => f.split(sep).join('/'))).toEqual(['components/ui/PageShell.tsx']);
  });
});

// CIV-6113/CIV-5347: the shell stamps no id or tabIndex into its static HTML (the not-found pages' HTML is frozen);
// activating the header's skip link gives the page heading its programmatic tab stop and moves focus to it.
describe('skip link target (CIV-6113)', () => {
  it('moves focus to the page heading on activation, with no tab stop in the static HTML', () => {
    const { container } = render(<PageShell><h1>Body heading</h1><p>Body</p></PageShell>);
    const heading = screen.getByRole('heading', { name: 'Body heading' });
    expect(container.querySelector('main')).not.toHaveAttribute('tabindex');
    expect(heading).not.toHaveAttribute('tabindex');
    fireEvent.click(screen.getByRole('link', { name: SKIP_TO_CONTENT }));
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(heading);
  });
});
