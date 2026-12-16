// CIV-6078 (Ryan, of "Go to Atlas →": "it looks skinnier now"): the arrow's line keeps its weight in px at the computer's smaller root.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ArrowLink from '../ArrowLink';

const line = (el: React.ReactElement) => Number(renderToStaticMarkup(el).match(/stroke-width="([\d.]+)"/)![1]);

describe("an arrow link's line (CIV-6078)", () => {
  it('is set in px for each size, and never scales with the icon', () => {
    expect(line(<ArrowLink as="button" tone="page">Go</ArrowLink>)).toBe(1.17);
    expect(line(<ArrowLink as="button" tone="quiet">Go</ArrowLink>)).toBe(1.02);
    expect(line(<ArrowLink as="button" tone="inline" size="xs">Go</ArrowLink>)).toBe(0.88);
    for (const props of [{}, { back: true }, { external: true }]) {
      expect(renderToStaticMarkup(<ArrowLink as="button" {...props}>Go</ArrowLink>)).toContain('vector-effect:non-scaling-stroke');
    }
  });
});
