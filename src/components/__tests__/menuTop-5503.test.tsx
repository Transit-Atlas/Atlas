/**
 * CIV-5503 (Ryan: "this should start lower on this page right like the \"on this page\" thing does"): the side menu starts
 * at one height whether it shows the "On this page" list or only links to other pages (the MCP page), so the two never
 * sit at different heights beside the same title.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PageContents, { MENU_TOP } from '../PageContents';

const LINKS = [{ href: '/a', label: 'A' }, { href: '/b', label: 'B' }];

describe('the side menu starts at one height (CIV-5503)', () => {
  it('a links-only menu and a full menu share the one top offset', () => {
    const { unmount } = render(<PageContents items={[]} links={LINKS} />);
    expect(screen.getByRole('navigation').className.split(/\s+/)).toContain(MENU_TOP);
    unmount();
    render(<PageContents title="Page" items={[{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }]} links={LINKS} />);
    expect(screen.getByRole('navigation').className.split(/\s+/)).toContain(MENU_TOP);
  });
});
