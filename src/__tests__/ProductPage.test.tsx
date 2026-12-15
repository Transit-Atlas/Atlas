import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { existsSync } from 'fs';
import { join } from 'path';
import ProductPage from '../pages/ProductPage';
import { PAGE_NAMES } from '../../shared/pageNames';
import { AI_ASSISTANT_COPY, DATA_SOURCE_TITLE, LIVE_PRODUCT_COPY, mcpProductCopy, PLANNERS_COPY, PRODUCT_SUBHEADINGS, STUDIO_PRODUCT_COPY } from '../../shared/noticeCopy';

// CIV-4301: Live's product page, laid out like For Researchers from the same shared parts, in Ryan's approved words.
describe('Live product page (CIV-4301)', () => {
  it('has its title, its cards, Where the Data Comes From and Request a Demo', () => {
    render(<ProductPage product="live" />);
    expect(screen.getByRole('heading', { level: 1, name: PAGE_NAMES.liveProduct })).toBeInTheDocument();
    for (const name of [...Object.values(LIVE_PRODUCT_COPY.cards).map(c => c.title), DATA_SOURCE_TITLE, 'Request a Demo']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
  });

  it('opens with Ryan\'s approved line, with no colon', () => {
    expect(LIVE_PRODUCT_COPY.intro).toBe('Atlas Live shows where vehicles are right now, and where service runs late or bunches up.');
  });

  it('says how late is Late in his words, from the shared limit', () => {
    expect(LIVE_PRODUCT_COPY.cards.week.text).toBe('Each route’s page shows how many trips ran late this week against last week, and at which hours. Late means more than 5.5 minutes behind schedule.');
  });

  it('alternates the picture side of every card', () => {
    const { container } = render(<ProductPage product="live" />);
    const sides = [...container.querySelectorAll('[data-picture-side]')].map(c => c.getAttribute('data-picture-side'));
    expect(sides.length).toBeGreaterThan(2);
    sides.slice(1).forEach((side, i) => expect(side).not.toBe(sides[i]));
  });
});

// CIV-4301: Studio's product page, in Editorial's words (CIV-4304), with the already-worded cards reused, not retyped.
describe('Studio product page (CIV-4301)', () => {
  it('has its title, Fleet, Schedules, Slowest Stretches, the AI card, Where the Data Comes From and Request a Demo', () => {
    render(<ProductPage product="studio" />);
    expect(screen.getByRole('heading', { level: 1, name: PAGE_NAMES.studioProduct })).toBeInTheDocument();
    for (const name of ['Fleet', 'Schedules', 'Slowest Stretches', 'Works with Your AI Tools', DATA_SOURCE_TITLE, 'Request a Demo']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
  });
  it('opens with Editorial\'s line and reuses the shared card text', () => {
    expect(STUDIO_PRODUCT_COPY.intro).toBe('Atlas Studio is a set of tools for one agency at a time, built on the same data as the map.');
    expect(STUDIO_PRODUCT_COPY.cards.schedules.text).toBe(PLANNERS_COPY.cards.beforeAfter.text);
    expect(STUDIO_PRODUCT_COPY.cards.ai.text).toBe(AI_ASSISTANT_COPY.cards.hosted.text);
    expect(PAGE_NAMES.studioVehicles).toBe('Fleet');
  });
  it('links its AI card to the MCP page (CIV-4543)', () => {
    render(<ProductPage product="studio" />);
    expect(screen.getByRole('link', { name: new RegExp(AI_ASSISTANT_COPY.aboutCard.link) })).toHaveAttribute('href', '/products/mcp');
  });
});

// CIV-4543: the hosted MCP's product page in Product's plan: five cards from AI_ASSISTANT_COPY (the tested card only once
// an app qualifies), Where the Data Comes From and Request a Demo, named "Atlas MCP" (CIV-4977).
describe('MCP product page (CIV-4543)', () => {
  it('has its title, its cards, Where the Data Comes From and Request a Demo, with no new headings', () => {
    render(<ProductPage product="mcp" />);
    expect(PAGE_NAMES.aiAssistant).toBe('Atlas MCP'); // CIV-4977 (Ryan, picked 1): "Atlas MCP", like Atlas Live and Atlas Studio
    expect(screen.getByRole('heading', { level: 1, name: PAGE_NAMES.aiAssistant })).toBeInTheDocument();
    const { ask, covers, hosted } = AI_ASSISTANT_COPY.cards;
    for (const name of [ask.title, covers.title, hosted.title, DATA_SOURCE_TITLE, 'Request a Demo']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('heading', { level: 2, name: AI_ASSISTANT_COPY.cards.example.title })).toBeNull();
    expect(screen.getByText(AI_ASSISTANT_COPY.intro)).toBeInTheDocument();
    expect(screen.getByText(AI_ASSISTANT_COPY.access, { exact: false })).toBeInTheDocument();
  });
  it('shows real map pictures on Ask in Your Own Words and What You Can Ask only, and the files exist', () => {
    const { container } = render(<ProductPage product="mcp" />);
    const sources = [...container.querySelectorAll('source, img')].map(e => e.getAttribute('srcset') ?? e.getAttribute('src') ?? '');
    const bases = new Set(sources.map(s => s.replace(/-(desktop|phone)-(light|dark)\.webp.*$/, '')).filter(Boolean));
    expect([...bases].sort()).toEqual(['/assets/planners/card-mcp-ask', '/assets/planners/card-mcp-covers']);
    for (const b of bases) for (const v of ['desktop-light', 'desktop-dark', 'phone-light', 'phone-dark']) {
      expect(existsSync(join(__dirname, '../../public', `${b}-${v}.webp`))).toBe(true);
    }
  });

  it('shows the real question and answer on Ask in Your Own Words and folds the coverage line into What You Can Ask', () => {
    const { ask, covers } = AI_ASSISTANT_COPY.cards;
    const copy = mcpProductCopy({ title: 'x', text: 'COVERAGE' }, null);
    expect(copy.cards.map(c => c.title)).toEqual([ask.title, covers.title, AI_ASSISTANT_COPY.cards.hosted.title]);
    // CIV-5712: the question and answer show as asked, the question once.
    expect(copy.cards[0]).toEqual({ title: ask.title, text: ask.text, exchange: AI_ASSISTANT_COPY.cards.example.exchange });
    render(<ProductPage product="mcp" />);
    expect(screen.getAllByText('How often does the 504 run on Sunday mornings?')).toHaveLength(1);
    expect(screen.getByText(/^The first trip leaves at 7:37 AM/)).toBeInTheDocument();
    expect(screen.queryByText(/the answer said/i)).toBeNull();
    expect(copy.cards[1].text).toBe(`${covers.text} COVERAGE`);
    expect(mcpProductCopy({ title: 'x', text: 'y' }, { title: 'T', text: 't' }).closing?.title).toBe('T');
  });

  it('closes Request a Demo with the plain privacy line, linked to the Privacy Policy\'s MCP section (CIV-5809)', () => {
    const { privacy } = AI_ASSISTANT_COPY;
    const { container } = render(<ProductPage product="mcp" />);
    const link = screen.getByRole('link', { name: privacy.link });
    expect(link).toHaveAttribute('href', privacy.href);
    expect(link.closest('p')?.textContent).toContain(`${AI_ASSISTANT_COPY.access} ${privacy.text}`);
    expect(container.textContent?.split(privacy.text)).toHaveLength(2);
  });

  it('shows no privacy line on Live or Studio (CIV-5809)', () => {
    for (const product of ['live', 'studio'] as const) {
      const { unmount } = render(<ProductPage product={product} />);
      expect(screen.queryByText(AI_ASSISTANT_COPY.privacy.link)).toBeNull();
      unmount();
    }
  });
});

// CIV-5019 (Ryan picked 1): each product page has a one-line subheading under its title, saying what it lets you do.
describe('product page subheadings (CIV-5019)', () => {
  for (const product of ['live', 'studio', 'mcp'] as const) {
    it(`${product}: the subheading sits right under the title`, () => {
      render(<ProductPage product={product} />);
      const line = screen.getByText(PRODUCT_SUBHEADINGS[product]);
      const title = screen.getByRole('heading', { level: 1 });
      expect(title.nextElementSibling).toBe(line);
    });
  }
  it('every line is one short sentence', () => {
    for (const line of Object.values(PRODUCT_SUBHEADINGS)) expect([line, line.endsWith('.') && line.split('. ').length === 1 && line.length <= 60]).toEqual([line, true]);
  });
});
