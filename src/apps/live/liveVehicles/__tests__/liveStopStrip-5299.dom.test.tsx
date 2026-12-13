// CIV-5299 (Ryan: "But 1"): on each 15 s update the vehicle card changes smoothly: a stop new to the strip slides in, a
// stop that turns from next into left keeps its row, nothing animates on the first draw, and the strip keeps one height.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LiveStopStrip } from '../LiveStopStrip';
import { vehicleStopKeys, type VehicleCardStop } from '../../../../../shared/vehicleCardModel';
import { LIVE_CARD_CHANGE_MS } from '../../../../../shared/rules/live';

const left = (name: string): VehicleCardStop => ({ name, value: 'On time', status: 'on_time' });
const next = (name: string): VehicleCardStop => ({ name, value: null, status: null, next: true, label: 'Next stop' });
const colour = () => undefined;
const rows = (c: HTMLElement) => [...c.querySelectorAll('li')];
const anim = (li: Element) => (li as HTMLElement).style.animation;

describe('vehicleStopKeys', () => {
  it('keeps a stop\'s key when it turns from next into left, and tells repeated names apart', () => {
    expect(vehicleStopKeys([left('A'), next('B')])[1]).toBe(vehicleStopKeys([left('A'), left('B'), next('C')])[1]);
    expect(new Set(vehicleStopKeys([left('Loop'), left('X'), next('Loop')])).size).toBe(3);
  });
});

describe('LiveStopStrip (CIV-5299 smooth changes)', () => {
  it('draws the first time at once, then slides in only the new stop, at the shared timing', () => {
    const { container, rerender } = render(<LiveStopStrip stops={[left('A'), next('B')]} colour={colour} />);
    expect(rows(container).map(anim)).toEqual(['', '']);
    rerender(<LiveStopStrip stops={[left('A'), left('B'), next('C')]} colour={colour} />);
    const after = rows(container).map(anim);
    expect(after[0]).toBe('');
    expect(after[1]).toBe('');
    expect(after[2]).toContain('live-slide-in');
    expect(after[2]).toContain(`${LIVE_CARD_CHANGE_MS}ms`);
  });
  it('keeps one height as the strip grows', () => {
    const { container, rerender } = render(<LiveStopStrip stops={[left('A'), next('B')]} colour={colour} />);
    const strip = container.querySelector('[data-testid=vehicle-stop-strip]') as HTMLElement;
    const h = strip.style.height;
    expect(h).not.toBe('');
    rerender(<LiveStopStrip stops={[left('A'), left('B'), left('C'), left('D'), left('E'), left('F'), left('G'), next('H')]} colour={colour} />);
    expect(strip.style.height).toBe(h);
  });
});
