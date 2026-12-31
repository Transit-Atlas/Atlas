import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MapAttribution } from '../MapAttribution';

describe('MapAttribution', () => {
  it('uses the shared map-pill label treatment for feedback and attribution', () => {
    render(<MapAttribution />);

    const feedback = screen.getByRole('link', { name: 'Feedback' });
    const about = screen.getByRole('link', { name: 'About Atlas' });
    expect(about).toHaveAttribute('href', '/about');
    const osm = screen.getByRole('link', { name: 'OpenStreetMap' });
    const carto = screen.getByRole('link', { name: 'CARTO' });
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
      'About Atlas',
      'Feedback',
      'OpenStreetMap',
      'CARTO',
    ]);

    for (const element of [feedback, about, osm, carto]) {
      expect(element.className).toContain('text-xs');
      expect(element.className).toContain('font-semibold');
      expect(element.className).toContain('leading-none');
    }

    expect(feedback.getAttribute('href')).toContain(encodeURIComponent('Feedback:\n\n\nPage:'));
  });

  it('folds About, What’s new and Feedback into one About card on phones', () => {
    render(<MapAttribution />);
    const about = screen.getByRole('button', { name: 'About' });
    expect(screen.getAllByRole('link', { name: 'About Atlas' })).toHaveLength(1);
    fireEvent.click(about);
    expect(screen.getAllByRole('link', { name: 'About Atlas' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Feedback' })).toHaveLength(2);
    expect(screen.getByText("What’s New")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getAllByRole('link', { name: 'Feedback' })).toHaveLength(1);
    fireEvent.click(about);
    fireEvent.pointerDown(document.body);
    expect(screen.getAllByRole('link', { name: 'Feedback' })).toHaveLength(1);
  });

  it('adds the Census credit while the shading is on, shrinkable on phones; unchanged when off', () => {
    const { container, rerender } = render(<MapAttribution contextLayerOn />);
    const credit = screen.getByRole('link', { name: 'U.S. Census Bureau' });
    expect(credit.closest('p')!.className).toContain('truncate');
    // No survey years from the tiles yet: no hover text rather than one without its years.
    expect(credit).not.toHaveAttribute('title');
    rerender(<MapAttribution contextLayerOn contextYear={2023} />);
    expect(screen.getByRole('link', { name: 'U.S. Census Bureau' })).toHaveAttribute('title', 'Source: U.S. Census Bureau, American Community Survey 5-year estimates (2019–2023) and TIGER/Line boundaries');
    expect(container.querySelector('[data-map-attribution]')!.className).toContain('max-sm:max-w-[calc(100vw-3.5rem-32px)]');
    rerender(<MapAttribution />);
    expect(screen.queryByRole('link', { name: 'U.S. Census Bureau' })).toBeNull();
    expect(container.querySelector('p.truncate')).toBeNull();
    // CIV-5010: the row clears the map controls on phones with the shading off too.
    expect(container.querySelector('[data-map-attribution]')!.className).toContain('max-sm:max-w-[calc(100vw-3.5rem-32px)]');
  });

  it('shows "Data provided by 511.org", linked to 511.org, while a 511-fed agency is in view (#1692)', () => {
    const { rerender } = render(<MapAttribution />);
    expect(screen.queryByRole('link', { name: 'Data provided by 511.org' })).toBeNull();
    rerender(<MapAttribution feedCredits={['511']} />);
    expect(screen.getByRole('link', { name: 'Data provided by 511.org' })).toHaveAttribute('href', 'https://511.org/');
  });

  it('credits MassDOT only while MBTA vehicles are on the map (CIV-2046)', () => {
    const { rerender } = render(<MapAttribution />);
    expect(screen.queryByRole('link', { name: 'MassDOT' })).toBeNull();
    rerender(<MapAttribution massDotOn />);
    expect(screen.getByRole('link', { name: 'MassDOT' })).toHaveAttribute('href', 'https://www.mass.gov/massdot-developers-data-sources');
    rerender(<MapAttribution massDotOn contextLayerOn contextYear={2023} />);
    expect(screen.getByRole('link', { name: 'U.S. Census Bureau' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MassDOT' })).toBeInTheDocument();
  });

  it('credits each agency in view whose licence requires it; a name opens Schedule sources there (CIV-461)', () => {
    const ttc = { slug: 'ttc', name: 'Toronto Transit Commission', shortName: 'TTC', url: 'https://open.toronto.ca/open-data-licence/', text: 'Contains information licensed under the Open Government Licence – Toronto.', label: { primary: 'TTC', secondary: 'Toronto' }, licenceName: 'Open Government Licence – Toronto', words: 'Contains information licensed under the Open Government Licence – Toronto.' };
    const opened: (string | null)[] = [];
    const { rerender } = render(<MapAttribution />);
    expect(screen.queryByRole('button', { name: 'TTC' })).toBeNull();
    rerender(<MapAttribution agencyCredits={[ttc]} massDotOn onCreditOpen={s => opened.push(s)} />);
    const name = screen.getByRole('button', { name: 'TTC' });
    expect(name).toHaveAttribute('title', ttc.text);
    fireEvent.click(name);
    expect(opened).toEqual(['ttc']);
    expect(screen.getAllByRole('link').map(l => l.textContent).at(-1)).toBe('MassDOT');
    expect(screen.queryByRole('button', { name: /other agenc/ })).toBeNull();
  });

  it('keeps the pill to one compact line: one entry per short name, then "and N other agencies" (CIV-461)', () => {
    const c = (slug: string, shortName: string) => ({ slug, name: `${shortName} full legal name`, shortName, url: `https://example.org/${slug}`, text: `${shortName} credit.`, label: { primary: shortName }, licenceName: 'CC BY 4.0', words: null });
    const opened: (string | null)[] = [];
    render(<MapAttribution agencyCredits={[c('muni', 'Muni'), c('kel', 'BC Transit'), c('kam', 'BC Transit'), c('act', 'AC Transit'), c('weta', 'WETA')]} onCreditOpen={s => opened.push(s)} />);
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(expect.arrayContaining(['Muni', 'BC Transit', 'and 2 other agencies']));
    expect(screen.queryByText(/full legal name/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'and 2 other agencies' }));
    expect(opened).toEqual([null]);
  });

  it('never cuts off a required agency credit: on a pill too narrow for any name, a count opens every one (CIV-5010)', () => {
    const c = (slug: string, shortName: string) => ({ slug, name: `${shortName} full legal name`, shortName, url: `https://example.org/${slug}`, text: `${shortName} credit.`, label: { primary: shortName }, licenceName: 'CC BY 4.0', words: null });
    const credits = [c('lametro', 'LA Metro'), c('metra', 'Metra'), c('miway', 'MiWay')];
    // Every box overflows, as on a phone whose row stops short of the map controls.
    const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return 9999; } });
    try {
      const opened: (readonly string[] | undefined)[] = [];
      render(<MapAttribution agencyCredits={credits} feedCredits={['511']} onCreditOpen={(_s, onMap) => opened.push(onMap)} />);
      // No name is half shown: each is either named in full or counted in the button that opens them all.
      const named = credits.filter(cr => screen.queryByRole('button', { name: cr.shortName }));
      const more = screen.getByRole('button', { name: '3 agencies' });
      expect(named).toHaveLength(0);
      // Still too wide for "3 agencies": the count shortens to "+3", keeping its spoken name.
      expect(more.textContent).toBe('+3');
      expect(more).toHaveAccessibleName('3 agencies');
      fireEvent.click(more);
      expect(opened).toEqual([credits.map(cr => cr.slug)]);
      // The feed's required credit stays a link on the pill.
      expect(screen.getByRole('link', { name: 'Data provided by 511.org' })).toBeInTheDocument();
      expect(document.querySelector('[data-map-attribution] p')!.className).not.toMatch(/truncate/);
      // CIV-7391: at large text even "+3" can be wider than a phone's row; the credit then wraps above About, and the rows over it step up.
      expect(document.querySelector('[data-map-attribution]')!.className).toContain('max-sm:!flex-wrap-reverse');
      expect(document.querySelector('[data-map-attribution] p')!.className).toContain('max-sm:!whitespace-normal');
      expect(document.documentElement.style.getPropertyValue('--map-credit-extra')).not.toBe('');
      cleanup();
      expect(document.documentElement.style.getPropertyValue('--map-credit-extra')).toBe('');
    } finally {
      if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw);
      else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
    }
  });

  it('names a single agency left over instead of "and 1 other agency" (#1920)', () => {
    const c = (slug: string, shortName: string) => ({ slug, name: `${shortName} full legal name`, shortName, url: `https://example.org/${slug}`, text: `${shortName} credit.`, label: { primary: shortName }, licenceName: 'CC BY 4.0', words: null });
    const opened: (string | null)[] = [];
    const { rerender } = render(<MapAttribution agencyCredits={[c('ttc', 'TTC'), c('go', 'GO Transit'), c('yrt', 'YRT')]} onCreditOpen={s => opened.push(s)} />);
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(expect.arrayContaining(['TTC', 'GO Transit', 'YRT']));
    expect(screen.queryByRole('button', { name: /other agenc/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'YRT' }));
    expect(opened).toEqual(['yrt']);
    // A name longer than the count it replaces stays counted, so the pill never grows past where the count fit.
    rerender(<MapAttribution agencyCredits={[c('ttc', 'TTC'), c('go', 'GO Transit'), c('long', 'A Very Long Regional Transit Name')]} />);
    expect(screen.getByRole('button', { name: 'and 1 other agency' })).toBeInTheDocument();
  });
});
