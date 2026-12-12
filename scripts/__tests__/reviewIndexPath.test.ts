import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reviewBlockedPage, reviewIndexAction } from '../reviewIndexPath';

const has = (name: string) => name === 'civ-3819';

describe('review folder links on the dev server (CIV-3882)', () => {
  it('serves the folder page for /_review/<name>/', () => {
    expect(reviewIndexAction('/_review/civ-3819/', has)).toEqual({ rewrite: '/_review/civ-3819/index.html' });
    expect(reviewIndexAction('/_review/civ-3819/?x=1', has)).toEqual({ rewrite: '/_review/civ-3819/index.html?x=1' });
  });

  it('redirects /_review/<name> to the folder so its pictures load', () => {
    expect(reviewIndexAction('/_review/civ-3819', has)).toEqual({ redirect: '/_review/civ-3819/' });
  });

  it('leaves files, missing folders and other paths alone', () => {
    expect(reviewIndexAction('/_review/civ-3819/index.html', has)).toBeNull();
    expect(reviewIndexAction('/_review/civ-3819/today.png', has)).toBeNull();
    expect(reviewIndexAction('/_review/civ-9999/', has)).toBeNull();
    expect(reviewIndexAction('/_review/../', () => true)).toBeNull();
    expect(reviewIndexAction('/apps/live', has)).toBeNull();
  });

  it('is wired into the dev server', () => {
    const config = readFileSync(resolve(import.meta.dirname, '../../vite.config.ts'), 'utf8');
    expect(config).toContain('reviewIndexAction(');
    expect(config).toMatch(/plugins: \[[\s\S]*reviewIndex,/);
  });
});

describe('reviewFilePath (CIV-4723)', () => {
  it('maps a review URL into the shared folder, and nothing outside it', async () => {
    const { reviewFilePath } = await import('../reviewIndexPath');
    expect(reviewFilePath('/_review/civ-4615/index.html', '/r')).toBe('/r/civ-4615/index.html');
    expect(reviewFilePath('/_review/civ-4615/after%20one.png?x=1', '/r/')).toBe('/r/civ-4615/after one.png');
    expect(reviewFilePath('/_review/../secret', '/r')).toBeNull();
    expect(reviewFilePath('/_review/civ-1/.env', '/r')).toBeNull();
    expect(reviewFilePath('/_review/civ-1//x', '/r')).toBeNull();
    expect(reviewFilePath('/apps/live', '/r')).toBeNull();
  });
});

describe('reviewBlockedPage (CIV-5104)', () => {
  const now = new Date('2026-12-11T12:00:00').getTime();
  const shots = (n: number) => Array.from({ length: n }, (_, i) => `<img src="s${i}.png">`).join('');

  it('replaces a page over the picture cap with the reason, however its pictures were made', () => {
    expect(reviewBlockedPage('/r/civ-4919/index.html', '/r', () => shots(30), now)).toMatch(/not shown: 30 pictures; the cap is 2/);
    expect(reviewBlockedPage('/r/civ-1/index.html', '/r/', () => '<script>["a.png","b.png","c.png"]</script>', now)).toMatch(/3 pictures/);
  });

  it('serves a page within the cap, a page older than the cap, and every other file', () => {
    expect(reviewBlockedPage('/r/civ-1/index.html', '/r', () => shots(2), now)).toBeNull();
    expect(reviewBlockedPage('/r/civ-1/index.html', '/r', () => shots(30), new Date('2026-12-08T12:00:00').getTime())).toBeNull();
    expect(reviewBlockedPage('/r/civ-1/today.png', '/r', () => shots(30), now)).toBeNull();
    expect(reviewBlockedPage('/r/civ-1/sub/index.html', '/r', () => shots(30), now)).toBeNull();
  });
});
