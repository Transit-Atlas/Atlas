import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { backLinkLabel } from '../../../shared/backLinks';
import { MemoryRouter } from 'react-router';
import DiagnosticsPageLayout from '../DiagnosticsPageLayout';
import { DIAGNOSTICS_PERFORMANCE_PATH, INTERNAL_GROUPS, INTERNAL_HOME_TITLE } from '../../../shared/internalPages';
import { INTERNAL_PATH } from '../../../shared/rules/paths';

// CIV-5129 (Ryan: "shoudlt his ui be updated at all too"): Load measurements gets the MCP pages' layout: the side menu with
// its sections, the internal home as the back link and any other Diagnostics page as a link.
describe('DiagnosticsPageLayout', () => {
  it('shows the page sections, the back link and any other Diagnostics page', () => {
    const others = INTERNAL_GROUPS.find(g => g.pages.some(p => p.path === DIAGNOSTICS_PERFORMANCE_PATH))!.pages.filter(p => p.path !== DIAGNOSTICS_PERFORMANCE_PATH);
    const { container } = render(
      <MemoryRouter>
        <DiagnosticsPageLayout path={DIAGNOSTICS_PERFORMANCE_PATH} title="Load measurements" items={[{ id: 'a', label: 'Section A' }, { id: 'b', label: 'Section B' }]}>
          <p>body</p>
        </DiagnosticsPageLayout>
      </MemoryRouter>,
    );
    // The menu folds away on narrow screens, so these are found by their addresses, not by role.
    expect(container.querySelector('a[href="#a"]')?.textContent).toBe('Section A');
    expect(container.querySelector('[data-contents-back]')?.getAttribute('href')).toBe(INTERNAL_PATH);
    expect(container.querySelector('[data-contents-back]')?.getAttribute('aria-label')).toBe(backLinkLabel(INTERNAL_HOME_TITLE));
    for (const p of others) expect(container.querySelector(`a[href="${p.path}"]`)?.textContent).toContain(p.title);
  });
});
