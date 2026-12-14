import { describe, expect, it } from 'vitest';
import { reviewPageLocalFiles, reviewPageMissingFiles } from '../reviewPageFiles';

const page = (css: string, imgs: string[]) =>
  `<html><head><link rel="stylesheet" href="${css}"></head><body>${imgs.map(s => `<img src="${s}" alt="">`).join('')}</body></html>`;
const files = (...paths: string[]) => (p: string) => paths.includes(p);

describe('review page files resolve (CIV-5559)', () => {
  it('passes a page whose stylesheet and pictures exist', () => {
    const exists = files('/r/_template/review.css', '/r/civ-1/today.png', '/r/civ-1/option-1.png');
    expect(reviewPageMissingFiles(page('../_template/review.css', ['today.png', 'option-1.png']), '/r/civ-1', exists)).toBeNull();
  });

  it('fails a page whose stylesheet is missing (a page built outside the shared _review folder)', () => {
    const exists = files('/r/ux/_review/civ-1/today.png');
    expect(reviewPageMissingFiles(page('../_template/review.css', ['today.png']), '/r/ux/_review/civ-1', exists))
      .toMatch(/stylesheet not found: \.\.\/_template\/review\.css/);
  });

  it('fails a page whose picture is missing', () => {
    const exists = files('/r/_template/review.css', '/r/civ-1/today.png');
    const problem = reviewPageMissingFiles(page('../_template/review.css', ['today.png', 'gone.png']), '/r/civ-1', exists);
    expect(problem).toMatch(/picture not found: gone\.png/);
    expect(problem).not.toMatch(/stylesheet/);
  });

  it('skips web, data and commented-out links, and decodes escaped names', () => {
    const html = `<!-- <img src="old.png"> --><link rel="stylesheet" href="https://x.test/a.css"><img src="data:image/png;base64,AA"><img src="my%20shot.png?v=2">`;
    expect(reviewPageLocalFiles(html)).toEqual({ stylesheets: [], images: ['my%20shot.png'] });
    expect(reviewPageMissingFiles(html, '/r/civ-1', files('/r/civ-1/my shot.png'))).toBeNull();
  });
});
