import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// CIV-3197: explain_method's text is the Docs page's own, as the public site builds it.
describe('explain_method text', () => {
  it('says lists show the route card\'s numbers (Atlas-Internal#2071, CIV-1447)', async () => {
    const { DOCS_METHOD_TEXT } = await import('./docsMethods.generated');
    expect(DOCS_METHOD_TEXT.figures).toMatch(/Route lists, including those on agency pages and in search, follow the route card’s numbers/);
    expect(DOCS_METHOD_TEXT.figures).not.toMatch(/show the filter’s value/);
  });
  it('matches the Docs page', async () => {
    vi.stubEnv('VITE_ATLAS_MODE', 'public');
    vi.stubEnv('DEV', false);
    vi.resetModules();
    const { docsMethodsFile } = await import('./docsMethodsRender');
    // Rendered here, after the env stubs, as the public site builds it (CIV-5855: the generator takes the HTML).
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { default: AboutDocsPage } = await import('../src/pages/AboutDocsPage');
    const out = docsMethodsFile(renderToStaticMarkup(createElement(AboutDocsPage)));
    const file = new URL('./docsMethods.generated.ts', import.meta.url);
    if (process.env.ATLAS_WRITE_DOCS_METHODS === '1') writeFileSync(file, out);
    expect(readFileSync(file, 'utf8'), 'Docs page changed: rerun with ATLAS_WRITE_DOCS_METHODS=1').toBe(out);
    vi.unstubAllEnvs();
  });
});

describe('explain_method', () => {
  it('answers every topic with the Docs text and a Docs link, and is listed', async () => {
    const { docsHandlers } = await import('./docsTools');
    const { DOCS_METHOD_TOPICS } = await import('./docsMethodTopics');
    const { TOOLS } = await import('./toolDefs');
    for (const t of DOCS_METHOD_TOPICS) {
      const res = docsHandlers.explain_method({ topic: t.key }) as { text: string; docsLink: string };
      expect(res.text.length, t.key).toBeGreaterThan(100);
      expect(res.docsLink).toMatch(/\/about\/docs#/);
    }
    expect(() => docsHandlers.explain_method({ topic: 'nope' })).toThrow(/Topics:/);
    expect(TOOLS.some(t => t.name === 'explain_method')).toBe(true);
  });
  it('says Live\'s measures are past service, on the live topic only (round 4 EM4)', async () => {
    const { docsHandlers } = await import('./docsTools');
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    expect((docsHandlers.explain_method({ topic: 'live' }) as { pastService?: string }).pastService).toBe(MCP_ANSWER_NOTES.livePastService);
    expect(docsHandlers.explain_method({ topic: 'frequency' })).not.toHaveProperty('pastService');
  });
});

// CIV-5849 (#1788/#1632): explain_method's text itself gives bunched and gapped apart from the shared cut-off
// definitions, and the branch rule in route_service's words (mcp/tools.ts periodsRead); other entries stay word for word.
describe('explain_method text gives the tools definitions, from the shared sources (CIV-5849)', () => {
  it('defines bunched and gapped as separate terms in the live text, never merged', async () => {
    const { docsHandlers } = await import('./docsTools');
    const { DEFAULT_CUTOFFS, bunchedText, gappedText } = await import('../shared/liveCutoffs');
    const text = (docsHandlers.explain_method({ topic: 'live' }) as { text: string }).text;
    expect(text).toContain(`Bunched: ${bunchedText(DEFAULT_CUTOFFS.bunchedWithinMin)}`);
    expect(text).toContain(`Gapped: ${gappedText(DEFAULT_CUTOFFS.gappedFactor)}`);
    expect(text).not.toContain('Bunching is when');
  });
  it('gives the branch rule as route_service does, on frequency and glossary', async () => {
    const { docsHandlers } = await import('./docsTools');
    for (const topic of ['frequency', 'glossary']) {
      const text = (docsHandlers.explain_method({ topic }) as { text: string }).text;
      expect(text, topic).toContain('main stretch plus its consistent branches');
      expect(text, topic).not.toContain('doesn’t set the route’s');
    }
  });
  it('leaves the other entries word for word from the Docs page', async () => {
    const { docsHandlers } = await import('./docsTools');
    const { DOCS_METHOD_TEXT } = await import('./docsMethods.generated');
    for (const topic of ['service', 'figures', 'quality']) {
      expect((docsHandlers.explain_method({ topic }) as { text: string }).text, topic).toBe(DOCS_METHOD_TEXT[topic]);
    }
  });
});

// CIV-5273 (Atlas-Internal#1632): explain_method's Live answer defines bunched and gapped apart, in the Live tools' own words.
describe('explain_method live gives bunched and gapped as the tools do (CIV-5273)', () => {
  it('uses the shared definitions route_now and route_reliability give', async () => {
    const { docsHandlers } = await import('./docsTools');
    const { DEFAULT_CUTOFFS, bunchedText, gappedText } = await import('../shared/liveCutoffs');
    const out = docsHandlers.explain_method({ topic: 'live' }) as { bunchedAndGapped: { bunched: string; gapped: string } };
    expect(out.bunchedAndGapped.bunched).toBe(bunchedText(DEFAULT_CUTOFFS.bunchedWithinMin));
    expect(out.bunchedAndGapped.gapped).toBe(gappedText(DEFAULT_CUTOFFS.gappedFactor));
    expect(docsHandlers.explain_method({ topic: 'service' })).not.toHaveProperty('bunchedAndGapped');
  });
});
