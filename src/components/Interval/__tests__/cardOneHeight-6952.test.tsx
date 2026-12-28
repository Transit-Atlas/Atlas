import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShapeProperties } from '../../../hooks/useIntervalStats';
import { SPARKLINE_HOURS } from '../../../../shared/config';
import { RouteCardHeadway } from '../panels/RouteCardHeadway';

// CIV-6952, CIV-359 (Ryan, 2026-10-20: "The panel changes size depending on where i hover in the sparkline which isnt ideal"):
// while an hour of the chart is pointed at, the card keeps one height, whichever hour it is.
const base = { routeId: '20', routeShortName: '20', routeType: 3, day: 'Weekday', serviceClass: 'regular', stretchRole: 'main', stretchIndex: 0 };
const row = (directionId: number, headsign: string, headway: number, headwayByHour: Record<number, number>) => ({
  ...base, directionId, headsign, tier: '15', headway, headwayByHour, headwayByPeriod: { amPeak: headway, midday: headway }, spanStart: '07:00', spanEnd: '13:50',
}) as unknown as ShapeProperties;
const west = row(1, 'Five Points', 5, { 7: 5, 8: 5, 12: 15, 13: 15 });
const east = row(0, 'Snapfinger Woods Drive', 15, { 7: 15, 8: 15, 12: 30, 13: 30 });

/** A stand-in for the browser's layout, which the test browser has none of: a row is one line for every 25 letters ("to Five Points every 5 min" fits, "every 15 min" doesn't), no shorter than it is held to. */
const LINE = 14;
const isRow = (el: Element) => el.classList.contains('text-xs') && el.classList.contains('rounded-lg');
const heightOf = (el: Element): number => {
  if ((el as HTMLElement).dataset.testid === 'hour-copies') return 0;
  if (isRow(el)) return Math.max(parseFloat((el as HTMLElement).style.minHeight) || 0, LINE * Math.ceil((el.textContent ?? '').length / 25));
  if (el.children.length === 0) return el.getAttribute('aria-hidden') === 'true' && el.tagName === 'DIV' && !el.className ? parseFloat((el as HTMLElement).style.height) || 0 : 0;
  return [...el.children].reduce((sum, child) => sum + heightOf(child), 0);
};

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { x: 0, y: 0, left: 0, top: 0, right: 240, width: 240, height: heightOf(this), bottom: 0, toJSON: () => ({}) } as DOMRect;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const draw = () => {
  const cardAt = (period: 'amPeak' | 'overnight', groups = [{ dirId: 1, realTier: [west], span: [] }, { dirId: 0, realTier: [east], span: [] }]) => (
    <RouteCardHeadway
      currentRoute={{ routeShortName: '20', routeLongName: null, directions: [west, east] }}
      routeSlug="marta"
      routeAgency={undefined}
      setSelectedAgencySlug={undefined}
      setSelectedRoute={() => {}}
      maxHeadway={Infinity}
      period={period}
      setPeriod={() => {}}
      directionGroups={groups}
      hideSpan={false}
      routeIsStale={false}
      selectedRouteOutOfFilter={false}
      expDateStr=""
      hoveredBranch={null}
      setHoveredBranch={() => {}}
    />
  );
  const { container, rerender } = render(cardAt('amPeak'));
  const card = container.firstElementChild as HTMLElement, chart = container.querySelector('.relative.z-10.flex > div') as HTMLElement;
  const rows = () => [...card.querySelectorAll('.text-xs.rounded-lg')].filter(el => !el.closest('[data-testid="hour-copies"]'));
  return {
    card,
    openPartWithNoRows: () => rerender(cardAt('overnight', [])),
    pointAt: (hour: number) => fireEvent.mouseMove(chart, { clientX: SPARKLINE_HOURS.indexOf(hour) * 10 + 5 }),
    leave: () => fireEvent.mouseOut(chart, { relatedTarget: document.body }),
    height: () => heightOf(card),
    rowsHeight: () => rows().reduce((sum, el) => sum + heightOf(el), 0),
    words: () => rows().map(el => el.textContent).join(' / '),
  };
};

describe('the card keeps one height while an hour of its chart is pointed at (CIV-6952)', () => {
  it('has its tallest hour\'s height at every hour, and its own again after', () => {
    const card = draw(), rest = card.height();
    const seen = SPARKLINE_HOURS.map(hour => { card.pointAt(hour); return { height: card.height(), rows: card.rowsHeight(), words: card.words() }; });
    // The hours' own words do differ in height, or this would prove nothing.
    expect(new Set(seen.map(s => s.rows)).size, JSON.stringify(seen.map(s => s.words))).toBeGreaterThan(1);
    expect(new Set(seen.map(s => s.height)).size).toBe(1);
    expect(seen[0].height - rest).toBe(Math.max(...seen.map(s => s.rows)) - Math.min(...seen.map(s => s.rows)));
    card.leave();
    expect(card.height()).toBe(rest);
    expect(document.querySelector('[data-testid="hour-copies"]')).toBeNull();
  });

  it('keeps that height when pressing an hour opens a part of the day with no rows', () => {
    const card = draw();
    card.pointAt(7);
    const kept = card.height();
    card.openPartWithNoRows();
    expect(card.words()).not.toContain('Five Points');
    expect(card.height()).toBe(kept);
  });

  it('puts the spare space at the bottom of the card, and hides the copies from everyone', () => {
    const card = draw();
    card.pointAt(7);
    const spare = card.card.lastElementChild as HTMLElement, copies = card.card.querySelector('[data-testid="hour-copies"]') as HTMLElement;
    expect(parseFloat(spare.style.height)).toBeGreaterThan(0);
    expect(copies.getAttribute('aria-hidden')).toBe('true');
    expect(copies.className).toMatch(/\binvisible\b.*\babsolute\b/);
  });
});
