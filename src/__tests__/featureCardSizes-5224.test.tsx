import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AboutPage from '../pages/AboutPage';
import ProductPage from '../pages/ProductPage';
import { FEATURE_CARD_SIZES } from '../components/FeatureCard';
import { PRODUCT_CARDS, productCardPicture } from '../content/productCards';
import { PAGE_CARD_SIZE } from '../../shared/featureInventory';

// CIV-5224 (Ryan: one card in "multiple sizes … but pull from the same info/code/editorial", "Full", "Compact" and Mini): one
// feature card with named sizes from one source, and each product's card content from one source.
const SRC = resolve(process.cwd(), 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (n === '__tests__' || n === 'node_modules') return [];
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
});
const users = files(SRC).filter(p => !p.endsWith('FeatureCard.tsx')).map(p => ({ p, src: readFileSync(p, 'utf8') })).filter(f => f.src.includes('<FeatureCard'));

describe('feature card sizes and content (CIV-5224)', () => {
  it('no page types a card size of its own: no class on a feature card, and every run of them uses a named size\'s list', () => {
    expect(users.length).toBeGreaterThan(3);
    for (const { p, src } of users) {
      expect(src, p).not.toMatch(/<FeatureCard\b[^>]*\bclassName=/);
      // A run of cards (a .map of them) is laid out by its size's list; a single card (Request a demo) has no list.
      if (/\.map\([^;]*?<FeatureCard\b/.test(src)) expect(src, p).toMatch(/FEATURE_CARD_SIZES(\.\w+|\[\w+\])\.list/);
    }
  });

  it('About and the product pages take product words from the one content source, never their own copy', () => {
    for (const name of ['pages/AboutPage.tsx', 'pages/ProductPage.tsx']) {
      const src = readFileSync(join(SRC, name), 'utf8');
      expect(src, name).toContain('PRODUCT_CARDS');
      expect(src, name).not.toMatch(/PRODUCT_SUBHEADINGS|PAGE_NAMES\.(liveProduct|studioProduct|aiAssistant)|ATLAS_MAP_ONE_LINE/);
    }
  });

  it('a product page\'s title and subheading are its card\'s', () => {
    const { container } = render(<ProductPage product="live" />);
    expect(container.textContent).toContain(PRODUCT_CARDS.live.title);
    expect(container.textContent).toContain(PRODUCT_CARDS.live.line);
  });

  const shown = Object.values(PRODUCT_CARDS).filter(c => c.show).length;

  // CIV-5752 (Ryan picked 1): About's product cards are Full, one per row, picture sides alternating.
  it('About shows every product as the shared card at Full, in the Full list', () => {
    const { container } = render(<AboutPage />);
    const row = container.querySelector<HTMLElement>('[data-product-row]')!;
    expect(row.className).toContain(FEATURE_CARD_SIZES.full.list);
    const cards = [...row.children] as HTMLElement[];
    expect(cards).toHaveLength(shown);
    cards.forEach((c, i) => {
      expect(c.dataset.cardSize).toBe('full');
      expect(c.dataset.pictureSide).toBe(i % 2 ? 'left' : 'right');
    });
  });

  it('the Mini row fits all four at every width: four equal columns, and nothing in a card can widen its column', () => {
    // Ryan picked "Mini, four across". Tailwind's grid-cols-N is N equal minmax(0, 1fr) columns, so the row never grows past
    // its width; min-w-0 lets a long word wrap inside its card. Measured at 1440, 1280, 1024, 768 and 390 wide: every card
    // inside the row (CIV-5224 review). No typed width anywhere in the card.
    expect(FEATURE_CARD_SIZES.mini.list).toMatch(/\blg:grid-cols-4\b/);
    expect(FEATURE_CARD_SIZES.mini.list).not.toMatch(/grid-cols-\[|auto-cols|w-\[|min-w-\[/);
    expect(FEATURE_CARD_SIZES.mini.card).toMatch(/\bmin-w-0\b/);
    expect(`${FEATURE_CARD_SIZES.mini.card} ${FEATURE_CARD_SIZES.mini.picture}`).not.toMatch(/(?<![\w-])w-(\d|\[)|(?<![\w-])min-w-(?!0\b)/);
  });
});

// CIV-5116 (Ryan: "otion 1 and 2 be available depending on what u need on the page"): a page's Mini cards show a crop or
// nothing, as the shared feature file picks; About picks none.
describe('Mini crop or none (CIV-5116)', () => {
  it('gives a crop only where the page picks crop, and every crop is a real file', () => {
    for (const card of Object.values(PRODUCT_CARDS)) {
      expect(productCardPicture(card, { size: 'mini', picture: 'none' })).toBeNull();
      expect(productCardPicture(card, { size: 'full' })).toBe(card.crop);
      expect(productCardPicture(card, { size: 'mini', picture: 'crop' })).toBe(card.crop);
      expect(statSync(resolve(process.cwd(), `public${card.crop}-desktop-light.webp`)).size).toBeGreaterThan(0);
    }
  });

  it('About reads its size and picture from PAGE_CARD_SIZE, never its own', () => {
    // CIV-5752 (Ryan picked 1): Full cards on About.
    expect(PAGE_CARD_SIZE.about).toEqual({ size: 'full' });
    const src = readFileSync(join(SRC, 'pages/AboutPage.tsx'), 'utf8');
    expect(src).toMatch(/PAGE_CARD_SIZE\.about/);
    expect(src).not.toMatch(/PRODUCT_SIZE = '(mini|full|compact)'/);
  });
});
