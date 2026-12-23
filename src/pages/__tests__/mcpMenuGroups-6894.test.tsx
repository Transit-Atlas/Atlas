// CIV-6894 (Ryan, of the MCP side menu: "we need to come up w a better way to organize these isdebars of links bc likehalf these
// are actual like dashboards and tools for example is just a info page", picked 1; then "The transition between this and other
// page menus needs to be better too and refactored likely as well"): one menu on every MCP page, its links under three
// headings, the open page marked and never dropped.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import McpPageLayout, { MCP_SUBPAGES } from '../McpPageLayout';
import { ON_THIS_PAGE_LABEL } from '../../../shared/noticeCopy';
import { PAGE_NAMES } from '../../../shared/pageNames';
import * as paths from '../../../shared/rules/paths';

const LIST = ['MCP', '# Dashboards', 'Analytics', 'Testing', 'Users', 'Questions', '# Setup', 'Connect', 'Generate', '# Reference', 'Tools'];
const HOME = paths.MCP_DOCS_PATH;
const SECTIONS = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];

describe('the one MCP side menu', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([HOME, ...MCP_SUBPAGES.map(p => p.href)])('%s shows the whole grouped list, with that page marked', page => {
    for (const items of [[], SECTIONS]) {
      const { container, unmount } = render(<MemoryRouter><McpPageLayout page={page} items={items}>text</McpPageLayout></MemoryRouter>);
      const box = container.querySelector('[data-contents-links]')!;
      expect([...box.children].map(el => (el.matches('[data-contents-group]') ? `# ${el.textContent}` : el.textContent))).toEqual(LIST);
      const marked = [...box.querySelectorAll('[aria-current="page"]')].map(el => el.textContent);
      expect(marked).toEqual([page === HOME ? 'MCP' : MCP_SUBPAGES.find(p => p.href === page)!.label]);
      // The page's own sections stay above the list.
      if (items.length) expect(container.querySelector('a[href="#a"]')!.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      unmount();
    }
  });

  it('on a phone is a closed box on every page, with or without sections (CIV-6921)', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
    for (const items of [[], SECTIONS.slice(0, 1), SECTIONS]) {
      const { container, unmount } = render(<MemoryRouter><McpPageLayout page={HOME} items={items}>text</McpPageLayout></MemoryRouter>);
      const box = container.querySelector('details')!;
      expect(box.open).toBe(false);
      // Named "MCP" where it holds only the pages' links, "On this page" where the page has sections above them.
      const name = items.length > 1 ? ON_THIS_PAGE_LABEL : PAGE_NAMES.mcpDocs;
      expect(box.querySelector('summary')!.textContent).toBe(name);
      expect(container.querySelector('nav')!.getAttribute('aria-label')).toBe(name);
      expect(box.querySelector('[data-contents-links] [aria-current="page"]')!.textContent).toBe('MCP');
      unmount();
    }
  });

  it('every MCP page names itself to the shared layout, by a path the menu lists', () => {
    const dir = join(__dirname, '..');
    const pages = readdirSync(dir).filter(f => /^Mcp.*Page\.tsx$/.test(f));
    const used = pages.map(f => paths[readFileSync(join(dir, f), 'utf8').match(/<McpPageLayout page=\{(\w+)\}/)?.[1] as keyof typeof paths]);
    expect(used.slice().sort()).toEqual([HOME, ...MCP_SUBPAGES.map(p => p.href)].sort());
  });
});
