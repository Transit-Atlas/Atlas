import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTACT_EMAIL } from '../../shared/contact';
import { FEATURES } from '../../shared/config';
import PlannersPage from '../pages/PlannersPage';
import coverage from '../../shared/data/atlas-coverage.json';

describe('For Transit Planners page (CIV-1320)', () => {
  it('has the approved title and section headings', () => {
    render(<PlannersPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'For Transit Planners' })).toBeInTheDocument();
    for (const name of [
      'Check Routes Against Your Standard',
      'Test Your Standard by Day and Time',
      'Every Agency on One Map',
      'Compare Two Schedules, Route by Route',
      'How Many Vehicles a Route Needs',
      'Find Where Routes Run Late',
      'Share What You Find',
      'Where the Data Comes From',
      'Request a Demo',
    ]) expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
  });

  it('says exactly how many agencies Atlas covers, from the published data, and links to the Docs on it (CIV-1724)', () => {
    render(<PlannersPage />);
    expect(screen.getByText(new RegExp(`^Atlas covers ${coverage.public.agencies} transit agencies in Canada and the US, read from`))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Read how Atlas works' })).toHaveAttribute('href', '/about/docs#data-flow');
  });

  it('alternates the picture side of the feature cards on desktop, right then left (CIV-1754)', () => {
    const { container } = render(<PlannersPage />);
    const sides = [...container.querySelectorAll('[data-picture-side]')].map(c => c.getAttribute('data-picture-side'));
    // Every card, the Request a demo card last, alternates, picture or not (CIV-1873: no card is a different size).
    expect(sides).toEqual(['right', 'left', 'right', 'left', 'right', 'left', 'right', 'left']);
  });

  it('keeps a card with no picture the same size as the rest: an empty grey area holds the picture\'s place (CIV-1873)', () => {
    const { container } = render(<PlannersPage />);
    const cards = [...container.querySelectorAll('[data-picture-side]')];
    // Before and after, Vehicles needed, Find Where Routes Run Late and the Request a demo card.
    expect(container.querySelectorAll('[data-empty-picture]')).toHaveLength(4);
    for (const card of cards) expect(card.querySelectorAll('picture, [data-empty-picture]').length, card.textContent ?? '').toBeGreaterThan(0);
    for (const empty of container.querySelectorAll('[data-empty-picture]')) expect(empty.className).toContain('aspect-[4/3]');
  });

  it('colours built cards with the frequency tints in order and Beta cards one grey (CIV-1873)', () => {
    const { container } = render(<PlannersPage />);
    const colours = [...container.querySelectorAll<HTMLElement>('[data-picture-side]')].map(c => c.style.background);
    const [frequency, dayTime, agencies, beforeAfter, vehicles, delays, share, demo] = colours;
    expect(new Set([beforeAfter, vehicles, delays]).size).toBe(1);
    expect(new Set([frequency, dayTime, agencies, share, demo, beforeAfter]).size).toBe(6);
  });

  it('marks the before and after, vehicles needed and delay cards Beta, with the shared tag beside the title (CIV-1793)', () => {
    const { container } = render(<PlannersPage />);
    const beta = [...container.querySelectorAll('section')].filter(s => s.querySelector('h2') && [...s.querySelectorAll('span')].some(t => t.textContent === 'Beta'));
    expect(beta.map(s => s.querySelector('h2')!.textContent)).toEqual(['Compare Two Schedules, Route by Route', 'How Many Vehicles a Route Needs', 'Find Where Routes Run Late']);
  });

  it('gives every feature card exactly two sentences, and its own Request a demo text (CIV-1793)', () => {
    const { container } = render(<PlannersPage />);
    const cards = [...container.querySelectorAll('section')].filter(s => s.querySelector('h2') && s.style.background);
    const features = cards.filter(c => c.querySelector('h2')!.textContent !== 'Request a Demo');
    expect(features).toHaveLength(7);
    for (const card of features) {
      const text = card.querySelector('p')!.textContent!;
      expect([card.querySelector('h2')!.textContent, text.split(/(?<=\.)\s+/).length]).toEqual([card.querySelector('h2')!.textContent, 2]);
    }
    expect(screen.getByText('We’ll explore your network with you and show how the map can back up your next service review.')).toBeInTheDocument();
  });

  it('shows the map pictures from its own folder: the hero, then one 4:3 picture per feature card, light and dark, desktop and phone (CIV-1701)', () => {
    const { container } = render(<PlannersPage />);
    const srcs = [...container.querySelectorAll('img')].map(img => img.getAttribute('src'));
    const phone = [...container.querySelectorAll('source')].map(s => s.getAttribute('srcset'));
    for (const theme of ['light', 'dark']) {
      expect(srcs).toContain(`/assets/planners/hero-${theme}.webp`);
      expect(phone).toContain(`/assets/planners/hero-phone-${theme}.webp`);
      for (const card of ['frequency', 'dayweek', 'agency', 'export']) {
        expect(srcs).toContain(`/assets/planners/card-${card}-desktop-${theme}.webp`);
        expect(phone).toContain(`/assets/planners/card-${card}-phone-${theme}.webp`);
      }
    }
    for (const img of container.querySelectorAll('img')) expect(img).toHaveAttribute('alt', '');
    for (const img of container.querySelectorAll('[data-picture-side] picture img')) expect(img.className).toContain('aspect-[4/3]');
  });

  it('opens the map from the top and ends with one Request a demo button, its only email link (CIV-1706, CIV-1751)', () => {
    render(<PlannersPage />);
    const open = screen.getAllByRole('link', { name: 'Try Atlas' });
    expect(open.map(a => a.getAttribute('href'))).toEqual(['/']);
    expect(screen.queryByRole('link', { name: CONTACT_EMAIL })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What Atlas Doesn’t Do' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Get in Touch' })).not.toBeInTheDocument();
    const demo = screen.getAllByRole('link', { name: 'Request a demo' });
    expect(demo).toHaveLength(1);
    expect(demo[0]).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}?subject=Request%20a%20demo`);
    // Ryan, 2026-11-16: the button sits in the shared Request a demo feature card, the last card on the page.
    expect(demo[0].closest('section')).toContainElement(screen.getByRole('heading', { level: 2, name: 'Request a Demo' }));
  });

  it('links its delay card to Live only when the Live flag is on (CIV-1705)', () => {
    render(<PlannersPage />);
    const open = screen.queryByRole('link', { name: 'Open Live' });
    if (FEATURES.live) expect(open).toHaveAttribute('href', '/apps/live');
    else expect(open).toBeNull();
  });
});

describe('For Transit Planners flag (CIV-1704: local only)', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it('is on only on the Vite dev server, never on a beta or public build', async () => {
    const flagFor = async (dev: boolean, mode: string) => {
      vi.resetModules();
      vi.stubEnv('DEV', dev);
      vi.stubEnv('VITE_ATLAS_MODE', mode);
      const config = await import('../../shared/config');
      return [config.FEATURES.plannersLink, config.seoFlags().planners];
    };
    expect(await flagFor(true, 'dev')).toEqual([true, true]);
    expect(await flagFor(false, 'beta')).toEqual([false, false]);
    expect(await flagFor(false, 'preview')).toEqual([false, false]);
    expect(await flagFor(false, 'public')).toEqual([false, false]);
  });
});
