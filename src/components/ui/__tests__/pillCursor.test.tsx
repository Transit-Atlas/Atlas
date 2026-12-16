import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import Pill from '../Pill';
import { DataUpTo } from '../../../apps/live/routeReport';

// A pill that is not a button gets the normal arrow on hover, never the text cursor.
describe('pill cursor', () => {
  it('a plain pill gets the normal arrow', () => {
    const { container } = render(<Pill as="span">Data up to Dec 14</Pill>);
    expect(container.firstElementChild?.className).toContain('cursor-default');
  });

  it('a button pill and a link pill keep their own cursor', () => {
    const button = render(<Pill onClick={() => {}}>x</Pill>);
    expect(button.container.firstElementChild?.className).not.toContain('cursor-default');
    const link = render(<Pill as="a" href="/x">x</Pill>);
    expect(link.container.firstElementChild?.className).not.toContain('cursor-default');
  });

  it('the "Data up to" pill gets the normal arrow', () => {
    const { container } = render(<DataUpTo pill dates={['2026-12-14']} />);
    expect(container.textContent).toContain('Data up to Dec 14');
    expect(container.firstElementChild?.className).toContain('cursor-default');
  });
});
