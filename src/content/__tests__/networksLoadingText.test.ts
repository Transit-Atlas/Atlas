import { describe, expect, it } from 'vitest';
import { networksLoadingText } from '../../../shared/noticeCopy';

// CIV-4889: the map's loading pill counts the agencies still loading, in Ryan's words ("Why not just how it used to be -
// loading x agencies or x agencies loading or smth"), never the loaded count ("Loading 10 of 12" with those 10 loaded).
describe('the agencies loading pill counts what is still loading (CIV-4889)', () => {
  it('reads "Loading 2 agencies…" with 10 of 12 loaded', () => {
    expect(networksLoadingText(10, 12)).toBe('Loading 2 agencies…');
    expect(networksLoadingText(11, 12)).toBe('Loading 1 agency…');
  });
  it('never shows the loaded count or a total', () => {
    for (const [loaded, requested] of [[3, 8], [10, 12], [7, 17]]) {
      const text = networksLoadingText(loaded, requested);
      expect(text).not.toContain(String(loaded));
      expect(text).not.toContain(` of `);
    }
  });
});
