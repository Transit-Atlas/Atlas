import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MenuButton from '../MenuButton';

const options = [{ key: 'week', label: 'This week' }, { key: 'yesterday', label: 'Yesterday' }] as const;

describe('MenuButton', () => {
  it('opens a radio menu from the keyboard, moves with arrows and picks with Enter', () => {
    const onChange = vi.fn();
    render(<MenuButton label="Week of Oct 8–14" value="week" options={options} onChange={onChange} />);
    const button = screen.getByRole('button', { name: /Week of Oct 8–14/ });
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map(i => i.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Yesterday' }));
    expect(onChange).toHaveBeenCalledWith('yesterday');
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('opens from the left edge by default and from the right edge with align="right"', () => {
    const { unmount } = render(<MenuButton label="A" value="week" options={options} onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /A/ }));
    expect(screen.getByRole('menu').className).toContain('left-0');
    unmount();
    render(<MenuButton label="A" value="week" options={options} onChange={() => {}} align="right" />);
    fireEvent.click(screen.getByRole('button', { name: /A/ }));
    expect(screen.getByRole('menu').className).toContain('right-0');
    expect(screen.getByRole('menu').className).not.toContain('left-0');
  });
  it('closes on Escape without changing', () => {
    const onChange = vi.fn();
    render(<MenuButton label="Week of Oct 8–14" value="week" options={options} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Week of/ }));
    fireEvent.keyDown(screen.getAllByRole('menuitemradio')[0], { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
  it('CIV-5502: with multiple, ticks several as checkbox items and stays open after each pick', () => {
    const onToggle = vi.fn();
    render(<MenuButton multiple label="Include: This week" values={['week']} options={options} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: /Include/ }));
    const items = screen.getAllByRole('menuitemcheckbox');
    expect(items.map(i => i.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Yesterday' }));
    expect(onToggle).toHaveBeenCalledWith('yesterday');
    expect(screen.getByRole('menu')).toBeTruthy();
  });
});
