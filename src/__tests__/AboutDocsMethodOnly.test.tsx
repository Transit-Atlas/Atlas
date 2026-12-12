import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// CIV-4904 (Ryan picked 1: "Docs covers method only"): the Docs page explains Atlas's method. Products (Studio, the MCP,
// Fleet, Live) have their own pages, so the Docs page has no section for them, even where their switches are on.
vi.mock('../../shared/config', async importOriginal => {
  const actual = await importOriginal<typeof import('../../shared/config')>();
  return { ...actual, FEATURES: { ...actual.FEATURES, studio: true, aiAssistant: true } };
});

import AboutDocsPage from '../pages/AboutDocsPage';
import { FEATURE_ROUTES } from '../../shared/config';
import { STUDIO_ABOUT_LEAD } from '../../shared/noticeCopy';

describe('Docs page covers method only (CIV-4904)', () => {
  it('has no Studio or MCP section, contents entry or product link, with both switches on', () => {
    const { container } = render(<AboutDocsPage />);
    // The site footer's product links (SiteFooter, shared by every page) are not the Docs page's own content.
    container.querySelectorAll('footer').forEach(f => f.remove());
    for (const id of ['studio', 'mcp']) {
      expect(container.querySelector(`#${id}`)).toBeNull();
      expect(container.querySelector(`a[href="#${id}"]`)).toBeNull();
    }
    expect(screen.queryByRole('heading', { name: /^Studio$|MCP/ })).toBeNull();
    // CIV-4977: the product page is named just "MCP", which the internal nav's MCP docs link also reads, so the product
    // link is checked by its address only.
    expect(container.querySelector(`a[href="${FEATURE_ROUTES.mcpProduct}"]`)).toBeNull();
    expect(container.textContent).not.toContain(STUDIO_ABOUT_LEAD);
  });
});
