// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('../../lib/prerenderedHome', async orig => ({ ...(await orig<typeof import('../../lib/prerenderedHome')>()), PRERENDERED_HOME_HTML: '<main><h1>Atlas</h1></main>' }));
import HomeHold from '../HomeHold';
import { MAP_PAINTED_ATTR, markMapPainted } from '../../lib/prerenderedHome';

afterEach(() => document.documentElement.removeAttribute(MAP_PAINTED_ATTR));

// CIV-4933: the home page's prerendered text covers the map until its first paint, then fades; never on a deep link.
describe('HomeHold (CIV-4933)', () => {
  it('keeps the prerendered home text on screen on "/" until the map paints, then fades it', async () => {
    const { container } = render(<MemoryRouter initialEntries={['/']}><HomeHold /></MemoryRouter>);
    const hold = container.querySelector('[data-home-hold]')!;
    expect(hold.textContent).toBe('Atlas');
    expect(hold.className).toContain('opacity-100');
    await act(async () => { markMapPainted(); });
    expect(hold.className).toContain('opacity-0');
  });
  it('shows nothing on a deep link or once the map has painted', () => {
    expect(render(<MemoryRouter initialEntries={['/agencies']}><HomeHold /></MemoryRouter>).container.innerHTML).toBe('');
    markMapPainted();
    expect(render(<MemoryRouter initialEntries={['/']}><HomeHold /></MemoryRouter>).container.innerHTML).toBe('');
  });
});
