import { fireEvent, render, screen, within } from '@testing-library/react';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { describe, expect, it } from 'vitest';
import FreeChildFaresPage from '../FreeChildFaresPage';
import ResearchPage from '../ResearchPage';
import { AIRPORT_STORY_DRAFT } from '../../../shared/researchStories';


/** The Research page's cards: CIV-4897's dev-only "Every Study" list links the same pages again, below the grid. */
const cardLinks = () => screen.getAllByRole('link').filter(link => !link.closest('[aria-labelledby="research-every-study"]'));
const cardLink = (name: RegExp) => {
  const found = cardLinks().filter(link => name.test(link.textContent ?? ''));
  expect(found).toHaveLength(1);
  return found[0];
};

describe('Free child fares (CIV-1149)', () => {
  it('keeps the ages no agency uses (15, 16) on the age axis, so the gap before 17 shows', () => {
    render(<FreeChildFaresPage />);
    const ages = within(screen.getByRole('group', { name: /How many agencies let children ride free up to each age/ }));
    expect(['14', '15', '16', '17'].map(age => ages.getAllByText(age).length > 0)).toEqual([true, true, true, true]);
  });

  it('shows the approved heading, both groups, the note and the table link', () => {
    render(<FreeChildFaresPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Free Child Fares' })).toBeInTheDocument();
    // CIV-1281: the finding is the page's first intro line, not a heading.
    expect(screen.queryByRole('heading', { name: 'Where kids ride free, age 5 is the most common cutoff.' })).toBeNull();
    expect(screen.getByText('Where kids ride free, age 5 is the most common cutoff.').closest('header')).not.toBeNull();
    expect(screen.getByText('375 of 565 agencies let children ride free up to a set age. Each bar counts the agencies whose free fare ends at that age.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Free Up to a Set Age' })).toBeInTheDocument();
    // #1290: the Other policies chart repeated the split bar's numbers, so only the split bar shows them.
    expect(screen.queryByRole('heading', { name: 'Other policies' })).toBeNull();
    expect(screen.getAllByText('Up to 5').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not found').length).toBeGreaterThan(0);
    // #1290: the note under the charts moved into Method, so this sentence is there once.
    expect(screen.getAllByText(/We couldn’t find a current official rule for 42 agencies\./)).toHaveLength(1);
    expect(screen.getByText(/Free fares up to 17 or 18 are usually youth programs\./).closest('[data-research-method]')).not.toBeNull();
    expect(screen.queryByText(/Each agency appears once/)).toBeNull();
    expect(screen.queryByText('Show as a table')).toBeNull();
    expect(screen.getByRole('group', { name: /How many agencies let children ride free up to each age/ })).toHaveAttribute('aria-details', screen.getByRole('table', { name: 'Free up to a set age' }).parentElement!.id);
    expect(screen.getByRole('heading', { level: 2, name: 'Free Up to a Set Age' })).toBeInTheDocument();
  });

  it('opens with the approved blurb and ends with Method, Canada and US numbers', () => {
    const { container } = render(<FreeChildFaresPage />);
    expect(screen.getByText('We read the official fare rules of 565 transit agencies to find up to what age children ride free, and under what conditions.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Method' })).toBeInTheDocument();
    expect([...container.querySelectorAll('[data-research-method] strong')].map(el => el.textContent)).toEqual(['Date conducted:', 'Sample:', 'Sources:', 'What counted:', 'Not found yet:', 'Limitations:']);
    expect(screen.getByText(/All 565 agencies Atlas covered on that date: 477 in the United States and 88 in Canada\./)).toBeInTheDocument();
    expect(screen.getByText(/^Only an agency’s own fare page, or its city or county fare bylaw, counted\.$/)).toBeInTheDocument();
  });

  it('draws the ages as the one chart, with its own table (CIV-1176, #1290)', () => {
    render(<FreeChildFaresPage />);
    const captions = screen.getAllByRole('table', { hidden: true }).map(t => t.querySelector('caption')?.textContent);
    expect(captions).toContain('Free up to a set age');
    expect(captions).not.toContain('Other policies');
    expect(screen.getByRole('group', { name: 'How many agencies let children ride free up to each age, from 1 to 18. Age 5 is the most common, at 130 agencies.' })).toBeInTheDocument();
  });

  it('gives every age from 1 to 18 a column, with no bar where no agency uses it, and counts above the bars (#1290)', () => {
    const { container } = render(<FreeChildFaresPage />);
    const chart = screen.getByRole('group', { name: /How many agencies let children ride free up to each age/ });
    const columns = [...chart.children];
    expect(columns).toHaveLength(18);
    expect(chart.querySelectorAll('button')).toHaveLength(16);
    expect(chart.querySelector('[title]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Up to 5: 130 agencies' })).toHaveTextContent('130');
    expect(screen.getByRole('button', { name: 'Up to 1: 1 agency' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Up to 15:/ })).toBeNull();
    expect(container.querySelector('[data-readout]')).toBeNull();
    // Count, bar and name are one target, with the pointer cursor, and the text can't be selected.
    const five = screen.getByRole('button', { name: 'Up to 5: 130 agencies' });
    expect(five).toHaveTextContent('130');
    expect(five).toHaveTextContent('5');
    expect(five).toHaveClass('cursor-pointer', 'select-none');
  });

  it('picks a column the way the split bar picks a part: the others fade and its name is highlighted (#1290)', () => {
    render(<FreeChildFaresPage />);
    const chart = screen.getByRole('group', { name: /How many agencies let children ride free up to each age/ });
    const columns = [...chart.querySelectorAll('button')];
    const bar = (b: HTMLElement) => b.querySelector('[data-bar]') as HTMLElement;
    const picked = () => chart.querySelector('[data-active]');
    // CIV-1281: the most common age (5) is highlighted while nothing else is.
    expect(picked()).toHaveTextContent('5');
    expect(bar(columns[4]).style.opacity).toBe('');
    expect(bar(columns[3]).style.opacity).toBe('0.35');
    fireEvent.mouseEnter(columns[3]);
    expect(picked()).toHaveTextContent('4');
    expect(bar(columns[3]).style.opacity).toBe('');
    expect(bar(columns[4]).style.opacity).toBe('0.35');
    fireEvent.mouseLeave(chart.parentElement!);
    expect(picked()).toHaveTextContent('5');
    fireEvent.click(columns[5]);
    expect(picked()).toHaveTextContent('6');
    fireEvent.click(columns[5]);
    expect(picked()).toHaveTextContent('5');
    // A tap fires the hover first: it picks the column rather than undoing that hover.
    fireEvent.mouseEnter(columns[6]);
    fireEvent.click(columns[6]);
    expect(picked()).toHaveTextContent('7');
    fireEvent.mouseLeave(chart.parentElement!);
    expect(picked()).toHaveTextContent('5');
    // Tabbing to a column picks it, and Enter (a click) keeps it picked.
    fireEvent.focus(columns[7]);
    fireEvent.click(columns[7]);
    expect(picked()).toHaveTextContent('8');
  });

  it('splits all 565 agencies into one bar by policy, counts in the legend (CIV-1176)', () => {
    render(<FreeChildFaresPage />);
    const bar = screen.getByRole('group', { name: 'How many agencies have each kind of free child fare policy, out of 565.' });
    const parts = [...bar.querySelectorAll('button')].map(b => b.getAttribute('aria-label'));
    expect(parts).toEqual([
      '375 agencies: Age limit', '64 agencies: Fare-free', '40 agencies: Height limit',
      '25 agencies: Student program', '4 agencies: Program only', '15 agencies: None', '42 agencies: Not found',
    ]);
    expect(parts.reduce((sum, p) => sum + Number(p!.split(' ')[0]), 0)).toBe(565);
  });

  it('opens with the three key figures, each straight from the data', () => {
    const { container } = render(<FreeChildFaresPage />);
    const figure = (label: string) => [...container.querySelectorAll('dt')].find(dt => dt.textContent === label)?.nextElementSibling?.textContent;
    expect(figure('Free up to age 5')).toBe('130');
    expect(figure('Free up to age 18')).toBe('47');
    expect(figure('Free for everyone')).toBe('64');
  });

  it('is a card on the Research page, labelled Data; the others are a Map and a Story (CIV-1167)', () => {
    render(<ResearchPage />);
    const card = (name: RegExp) => cardLink(name);
    expect(card(/Overnight service/i)).toHaveTextContent(/^Map/);
    expect(card(/Frequent service/i)).toHaveTextContent(/^Story/);
    expect(card(/Free child fares/i)).toHaveTextContent(/^Data/);
    expect(screen.queryByRole('heading', { name: 'Stories' })).toBeNull();
    expect(card(/Free child fares/i)).toHaveAttribute('href', '/research/free-child-fares');
    expect(card(/Free child fares/i)).toHaveTextContent('The age kids stop riding free.');
  });

  it('lists draft stories after the published ones with a Draft tag, on the dev server only (CIV-1550)', () => {
    render(<ResearchPage />);
    const links = cardLinks();
    const draft = cardLink(new RegExp(AIRPORT_STORY_DRAFT.cardTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')); // CIV-5007: the card reads the story's title
    expect(links.indexOf(draft)).toBe(links.indexOf(cardLink(/Free child fares/i)) + 1);
    expect(draft).toHaveAttribute('href', '/research/airports/story');
    expect(draft).toHaveTextContent(/^DraftStory/);
    expect(cardLink(/Free child fares/i)).not.toHaveTextContent('Draft');
  });

  it('maps each state and province as a square tile: its most common free age, a tie as Mix, few agencies dashed (CIV-1282)', () => {
    render(<FreeChildFaresPage />);
    const map = screen.getByRole('group', { name: 'Most common free age, by state and province, for 63 states and provinces.' });
    const tiles = [...map.querySelectorAll('button')];
    expect(tiles).toHaveLength(63);
    expect(screen.getByRole('button', { name: 'Washington: most common free age 18, 25 agencies, 20 with an age limit.' })).toHaveTextContent('WA1825');
    expect(screen.getByRole('button', { name: 'Ontario: most common free age 12, 35 agencies, 33 with an age limit.' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alberta: a tie between ages 5, 12, 6 agencies, 5 with an age limit.' })).toHaveTextContent('Mix');
    expect(screen.getByRole('button', { name: 'Delaware: no age limit found, 1 agency, 0 with an age limit.' })).toHaveTextContent(MISSING_VALUE);
    // One or two agencies with an age limit: dashed.
    expect(screen.getByRole('button', { name: /^Oklahoma:/ }).querySelector('.border-dashed')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^California:/ }).querySelector('.border-dashed')).toBeNull();
    // Picked the split bar's way: the others fade.
    const wa = screen.getByRole('button', { name: /^Washington:/ });
    fireEvent.mouseEnter(wa);
    expect(wa.style.opacity).toBe('');
    expect(screen.getByRole('button', { name: /^Oregon:/ }).style.opacity).toBe('0.35');
    expect(map).toHaveAttribute('aria-details', screen.getByRole('table', { name: 'Most common free age, by state and province' }).parentElement!.id);
  });
});
