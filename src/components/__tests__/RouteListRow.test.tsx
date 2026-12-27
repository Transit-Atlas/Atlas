import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RouteListRow from '../RouteListRow';

describe('RouteListRow selected state', () => {
  it('exposes the selected row to screen readers', () => {
    render(<RouteListRow shortName="501" name="Queen" selected />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-current', 'true');
  });

  it('does not mark unselected rows', () => {
    render(<RouteListRow shortName="504" name="King" />);
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-current');
  });
});

describe('RouteListRow disabled state', () => {
  it('disables a row that cannot be opened', () => {
    render(<RouteListRow shortName="N501" name="Queen" disabled />);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('keeps rows enabled by default', () => {
    render(<RouteListRow shortName="N501" name="Queen" />);
    expect(screen.getByRole('button')).not.toBeDisabled();
  });
});

// CIV-4607: a hovered row that unmounts gets no mouseleave; its hover must end anyway, or the map keeps a search
// result's fade (every line thin and pale) with nothing selected.
describe('RouteListRow hover', () => {
  it('ends the hover when a hovered row unmounts', () => {
    const onHoverChange = vi.fn();
    const { unmount } = render(<RouteListRow shortName="1" name="Bowness" onHoverChange={onHoverChange} />);
    fireEvent.mouseEnter(screen.getByRole('button'));
    expect(onHoverChange).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onHoverChange).toHaveBeenLastCalledWith(false);
  });

  it('says nothing when a row that is not hovered unmounts', () => {
    const onHoverChange = vi.fn();
    const { unmount } = render(<RouteListRow shortName="1" name="Bowness" onHoverChange={onHoverChange} />);
    fireEvent.mouseEnter(screen.getByRole('button'));
    fireEvent.mouseLeave(screen.getByRole('button'));
    onHoverChange.mockClear();
    unmount();
    expect(onHoverChange).not.toHaveBeenCalled();
  });
});

// CIV-7578: at 32px text on a phone, Live's figures squeezed the route names to nothing.
describe('RouteListRow at very large text', () => {
  it('keeps room for the name and lets the figure drop under it', () => {
    render(<RouteListRow shortName="7" name="Bathurst" right={<span>4–13 min apart</span>} />);
    expect(screen.getByRole('button').className).toContain('narrow-large-text:flex-wrap');
    expect(screen.getByText('Bathurst').closest('div')!.className).toContain('narrow-large-text:basis-28');
  });
});
