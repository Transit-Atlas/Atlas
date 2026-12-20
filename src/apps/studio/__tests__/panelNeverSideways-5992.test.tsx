import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PanelBody } from '../../../components/ui/Panel';

// CIV-5992 (Ryan's shot: the route panel's first columns cut off at its edge): a table wider than the panel scrolled it sideways.
describe("Studio's panels never scroll sideways (CIV-5992)", () => {
  it('a panel body only scrolls down', () => {
    const { container } = render(<PanelBody />);
    expect((container.firstChild as HTMLElement).className).toMatch(/overflow-x-hidden/);
  });
});
