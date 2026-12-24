import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import LineChart from '../LineChart';
import ScatterPlot from '../ScatterPlot';
import { FADED_OPACITY } from '../useActivePart';

describe('ScatterPlot', () => {
  it('gives every dot a name and puts the figures in a table', () => {
    render(<ScatterPlot label="Metros" xTitle="People" yTitle="Share" formatX={String} formatY={v => `${v}%`}
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one' }, { key: 'b', label: 'B', x: 2, y: 20, sentence: 'two' }]} />);
    expect(screen.getByRole('table', { name: 'Metros', hidden: true })).toBeInTheDocument();
    expect(screen.getAllByRole('cell', { hidden: true }).length).toBeGreaterThanOrEqual(4);
  });
});

describe('LineChart', () => {
  it('draws nothing for no points and a table for some', () => {
    const { container, rerender } = render(<LineChart points={[]} label="L" yTitle="Min" formatY={String} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<LineChart label="L" yTitle="Min" formatY={String} points={[{ x: 1, y: 5, label: '2019', sentence: 'a' }, null, { x: 2, y: 6, label: '2020', sentence: 'b' }]} />);
    expect(screen.getByRole('table', { name: 'L', hidden: true })).toBeInTheDocument();
  });
});

describe('with a measured width the charts draw their marks', () => {
  const original = HTMLElement.prototype.getBoundingClientRect;
  beforeEach(() => { HTMLElement.prototype.getBoundingClientRect = () => ({ width: 400, height: 200, top: 0, left: 0, right: 400, bottom: 200, x: 0, y: 0, toJSON: () => ({}) }); });
  afterEach(() => { HTMLElement.prototype.getBoundingClientRect = original; });

  // CIV-4927 (Ryan: "why not make this a popup beside the dot instead of here"; "having calls there is odd why not have it
  // beside one of th enumbers").
  it('scatter: the dot\'s line opens in a popup beside the dot, and the unit sits beside the last x number', () => {
    render(<ScatterPlot label="Tools" xTitle="Calls" yTitle="Average time" formatX={String} formatY={String} formatXEnd={v => `${v} calls`}
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one' }, { key: 'b', label: 'B', x: 2, y: 20, sentence: 'two' }]} />);
    expect(screen.queryByTestId('scatter-popup')).toBeNull();
    fireEvent.focus(screen.getByRole('img', { name: 'A: one' }));
    const popup = screen.getByTestId('scatter-popup');
    expect(popup).toHaveTextContent('A one');
    expect(popup.style.left).not.toBe('');
    fireEvent.focus(screen.getByRole('img', { name: 'B: two' }));
    expect(screen.getByTestId('scatter-popup').style.right).not.toBe('');
    // Ryan: "it shows me th eI pointer here": the popup never takes the pointer, and the chart never shows a text cursor.
    expect(screen.getByTestId('scatter-popup').className).toMatch(/pointer-events-none/);
    expect(screen.getByRole('group', { name: 'Tools' }).className).toMatch(/cursor-default/);
    const ticks = [...document.querySelectorAll('svg text')].map(t => t.textContent);
    expect(ticks).toContain('2 calls');
    expect(ticks).not.toContain('Calls');
  });

  it('scatter: a dot\'s note shows under its line in the popup and is read with it (CIV-5322)', () => {
    render(<ScatterPlot label="Tools" xTitle="Calls" yTitle="Average time" formatX={String} formatY={String}
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one', note: 'What A does.' }, { key: 'b', label: 'B', x: 2, y: 20, sentence: 'two' }]} />);
    fireEvent.focus(screen.getByRole('img', { name: 'A: one What A does.' }));
    expect(screen.getByTestId('scatter-popup')).toHaveTextContent('A one');
    expect(screen.getByText('What A does.').closest('[data-testid="scatter-popup"]')).not.toBeNull();
    fireEvent.focus(screen.getByRole('img', { name: 'B: two' }));
    expect(screen.getByTestId('scatter-popup')).toHaveTextContent(/^B two$/);
  });

  it('scatter: the popup opens on the side away from the dot\'s name', () => {
    HTMLElement.prototype.getBoundingClientRect = () => ({ width: 800, height: 200, top: 0, left: 0, right: 800, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
    render(<ScatterPlot label="Tools" xTitle="Calls" yTitle="Average time" formatX={String} formatY={String} labelDots
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one' }, { key: 'b', label: 'B', x: 50, y: 15, sentence: 'two' }, { key: 'c', label: 'C', x: 100, y: 20, sentence: 'three' }]} />);
    fireEvent.focus(screen.getByRole('img', { name: 'B: two' }));
    const popup = screen.getByTestId('scatter-popup');
    const nameAt = [...document.querySelectorAll('svg text')].find(t => t.textContent === 'B')!;
    const nameLeft = nameAt.getAttribute('text-anchor') === 'end';
    expect(nameLeft ? popup.style.left : popup.style.right).not.toBe('');
  });

  it('scatter: with no room on either side, the popup stays inside the chart (CIV-6679)', () => {
    render(<ScatterPlot label="Chats" xTitle="Total" yTitle="Output" formatX={String} formatY={String} fitPopup
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one' }, { key: 'b', label: 'B', x: 50, y: 15, sentence: 'two' }, { key: 'c', label: 'C', x: 100, y: 20, sentence: 'three' }]} />);
    fireEvent.focus(screen.getByRole('img', { name: 'B: two' }));
    const left = parseFloat(screen.getByTestId('scatter-popup').style.left);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + 224).toBeLessThanOrEqual(400);
  });

  it('scatter: a dot covering another names both in its popup (CIV-6679)', () => {
    render(<ScatterPlot label="Chats" xTitle="Total" yTitle="Output" formatX={String} formatY={String} fitPopup
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one' }, { key: 'b', label: 'B', x: 1, y: 10, sentence: 'two' }, { key: 'c', label: 'C', x: 100, y: 20, sentence: 'three' }]} />);
    fireEvent.focus(screen.getByRole('img', { name: 'B: two' }));
    expect(screen.getByTestId('scatter-popup')).toHaveTextContent(/^B two\s*A one$/);
  });

  it('scatter: a popup naming several dots keeps only the picked dot\'s note, so it stays short (CIV-6752)', () => {
    render(<ScatterPlot label="Tools" xTitle="Calls" yTitle="Time" formatX={String} formatY={String} fitPopup
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one', note: 'About A.' }, { key: 'b', label: 'B', x: 1, y: 10, sentence: 'two', note: 'About B.' }, { key: 'c', label: 'C', x: 100, y: 20, sentence: 'three' }]} />);
    const dot = screen.getByRole('img', { name: /^B: two/ });
    fireEvent.focus(dot);
    expect(screen.getByTestId('scatter-popup')).toHaveTextContent(/^B two\s*About B\.\s*A one$/);
    // A click or tap leaves no ring; only a dot reached by keyboard has one.
    expect(dot.getAttribute('class')).toContain('[&:focus:not(:focus-visible)]:outline-none');
  });

  it('scatter: without fitPopup the popup is about the one dot, level with it (the MCP charts, until CIV-6955)', () => {
    render(<ScatterPlot label="Tools" xTitle="Calls" yTitle="Time" formatX={String} formatY={String}
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one' }, { key: 'b', label: 'B', x: 1, y: 10, sentence: 'two' }, { key: 'c', label: 'C', x: 100, y: 20, sentence: 'three' }]} />);
    fireEvent.focus(screen.getByRole('img', { name: /^B: two/ }));
    const popup = screen.getByTestId('scatter-popup');
    expect(popup).toHaveTextContent(/^B two$/);
    expect(popup.style.maxWidth).toBe('224px');
    expect(popup.firstElementChild).toHaveClass('contents');
    expect(popup.style.transform).toBe('translateY(-50%)');
  });

  it('scatter: tapping a dot whose popup is open keeps it open; leaving the dot closes it (CIV-6752)', () => {
    render(<ScatterPlot label="Two" xTitle="Calls" yTitle="Time" formatX={String} formatY={String} points={[
      { key: 'a', label: 'a', x: 10, y: 10, sentence: 'first' }, { key: 'b', label: 'b', x: 90, y: 90, sentence: 'second' }]} />);
    const dot = screen.getByRole('img', { name: /^a: first/ });
    for (let tap = 0; tap < 3; tap++) { fireEvent.click(dot); expect(screen.getByTestId('scatter-popup').textContent).toContain('first'); }
    fireEvent.blur(dot);
    expect(screen.queryByTestId('scatter-popup')).toBeNull();
  });

  it('scatter: Escape closes the popup of the focused dot, which keeps the app\'s focus outline (CIV-6759)', () => {
    render(<ScatterPlot label="Two" xTitle="Calls" yTitle="Time" formatX={String} formatY={String} points={[
      { key: 'a', label: 'a', x: 10, y: 10, sentence: 'first' }, { key: 'b', label: 'b', x: 90, y: 90, sentence: 'second' }]} />);
    const [a, b] = [screen.getByRole('img', { name: /^a: first/ }), screen.getByRole('img', { name: /^b: second/ })];
    fireEvent.focus(a);
    fireEvent.keyDown(a, { key: 'ArrowRight' });
    expect(screen.getByTestId('scatter-popup')).toHaveTextContent('first');
    fireEvent.keyDown(a, { key: 'Escape' });
    expect(screen.queryByTestId('scatter-popup')).toBeNull();
    expect(Number(b.getAttribute('opacity'))).toBe(1);
    // The dot is as dark as the accent, so a recoloured edge showed no focus at all once the popup closed.
    expect(a.getAttribute('class')).toContain('focus-visible:outline-[var(--accent)]');
    // Only a click's or tap's focus may drop the outline (CIV-6752), never the keyboard's.
    expect(a.getAttribute('class')!.replace('[&:focus:not(:focus-visible)]:outline-none', '')).not.toContain('outline-none');
    fireEvent.focus(b);
    expect(screen.getByTestId('scatter-popup')).toHaveTextContent('second');
  });

  it('scatter: a focused dot says what it is and fades the others', () => {
    render(<ScatterPlot label="Metros" xTitle="People" yTitle="Share" formatX={String} formatY={v => `${v}%`}
      points={[{ key: 'a', label: 'A', x: 1, y: 10, sentence: 'one' }, { key: 'b', label: 'B', x: 2, y: 20, sentence: 'two' }]} />);
    const dot = screen.getByRole('img', { name: 'A: one' });
    fireEvent.focus(dot);
    expect(screen.getByText('one')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'B: two' })).toHaveAttribute('opacity', String(FADED_OPACITY));
    expect(dot).toHaveAttribute('opacity', '1');
  });

  it('line: a gap breaks the line into two paths', () => {
    const { container } = render(<LineChart label="L" yTitle="Min" formatY={String} points={[
      { x: 1, y: 5, label: '2018', sentence: 'a' }, { x: 2, y: 6, label: '2019', sentence: 'b' }, null,
      { x: 4, y: 7, label: '2021', sentence: 'c' }, { x: 5, y: 8, label: '2022', sentence: 'd' },
    ]} />);
    expect(container.querySelectorAll('path')).toHaveLength(2);
  });

  // CIV-5782 (Ryan: "the tallest point should always have its number shown by the dot then if u hover to another area it
  // shows the number for there").
  it('line: the highest point is labelled; hovering or tapping another moves the label; leaving with a mouse brings it back', () => {
    const { container } = render(<LineChart label="L" yTitle="Visitors" formatY={v => `${v}`} points={[
      { x: 1, y: 40, label: 'Dec 7', sentence: 'a' }, { x: 2, y: 103, label: 'Dec 8', sentence: 'b' }, { x: 3, y: 60, label: 'Dec 9', sentence: 'c' },
    ]} />);
    const label = () => container.querySelector('[data-point-label]')?.textContent;
    expect(label()).toBe('103 Dec 8');
    const hits = container.querySelectorAll('rect[fill="transparent"]');
    fireEvent.pointerEnter(hits[2]);
    expect(label()).toBe('60 Dec 9');
    fireEvent.pointerLeave(container.querySelector('svg')!, { pointerType: 'mouse' });
    expect(label()).toBe('103 Dec 8');
    // A tap keeps its point labelled after the finger lifts.
    fireEvent.pointerDown(hits[0]);
    fireEvent.pointerLeave(container.querySelector('svg')!, { pointerType: 'touch' });
    expect(label()).toBe('40 Dec 7');
  });
});

describe('bars (CIV-5783)', () => {
  const original = HTMLElement.prototype.getBoundingClientRect;
  beforeEach(() => { HTMLElement.prototype.getBoundingClientRect = () => ({ width: 400, height: 200, top: 0, left: 0, right: 400, bottom: 200, x: 0, y: 0, toJSON: () => ({}) }); });
  afterEach(() => { HTMLElement.prototype.getBoundingClientRect = original; });
  const pts = [{ x: 1, y: 40, label: 'Dec 7', sentence: 'a' }, { x: 2, y: 103, label: 'Dec 8', sentence: 'b' }];

  it('draws a bar per day with the second series as a line over them, and keeps the peak label', () => {
    const { container } = render(<LineChart bars label="L" yTitle="Visitors" formatY={String} name="Visitors" points={pts} second={{ name: 'Returning visitors', values: [10, 30] }} />);
    expect(container.querySelectorAll('[data-bar]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-bar-lower]')).toHaveLength(0);
    expect(container.querySelectorAll('path')).toHaveLength(1);
    expect(container.querySelector('[data-point-label]')?.textContent).toBe('103 Dec 8');
  });

  it('stacks the lower part under the rest, names both in the key and the table', () => {
    const { container } = render(<LineChart bars label="L" yTitle="Visitors" formatY={String} points={pts} stack={{ name: 'Returning visitors', restName: 'New visitors', values: [10, 30] }} />);
    expect(container.querySelectorAll('[data-bar-lower]')).toHaveLength(2);
    expect(container.querySelector('figure')?.textContent).toContain('New visitors');
    expect(screen.getByRole('columnheader', { name: 'Returning visitors', hidden: true })).toBeInTheDocument();
  });
});

describe('peakIndex (CIV-5782)', () => {
  it('picks the highest point, the first on a tie', async () => {
    const { peakIndex } = await import('../LineChart');
    const pt = (y: number) => ({ x: y, y, label: '', sentence: '' });
    expect(peakIndex([pt(1), pt(5), pt(5), pt(2)])).toBe(1);
  });
});

// CIV-4928 (Questions, on the MCP tools scatter: the dots had no names): each dot's name goes beside it, never on another.
import { nameRect, placeDotLabels, popupPlace, scatterLayout } from '../ScatterPlot';
// Build stats' chats on Dec 22 (total and output tokens, millions).
const CHATS: [string, number, number][] = [['main checkout', 12.58, 0.0379], ['Other Atlas MCP sessions', 4432, 8.846], ['data', 10915, 22.33], ['live', 8651, 15.66], ['manager', 17385, 29.35], ['questions', 2204, 6.45], ['strategy', 1855, 8.554], ['studio', 4147, 8.494], ['ux', 7145, 15.94], ['admin', 10135, 22.29], ['mcp', 5410, 12.38], ['editorial', 2667, 5.528], ['marketing', 892.3, 1.893], ['outreach', 618.2, 4.439], ['product', 122.3, 1.047], ['api', 816.8, 2.136], ['history', 13.64, 0.064], ['research', 1017, 2.576], ['testing', 67.48, 0.2911], ['demo', 0.4382, 0.005]];
const CHAT_DOTS = CHATS.map(([label, x, y]) => ({ key: label, label, x: x * 1e6, y: y * 1e6, sentence: '' }));
describe('Dot names beside the dots (CIV-4928)', () => {
  it('places names apart, on another side when the first is taken, and inside the plot', () => {
    const box = { left: 0, right: 400, top: 0, bottom: 300 };
    const placed = placeDotLabels([
      { key: 'a', label: 'route_frequency', x: 100, y: 100 },
      { key: 'b', label: 'list_agencies', x: 110, y: 100 },
      { key: 'c', label: 'trip_time', x: 395, y: 200 },
    ], box);
    expect(placed.get('a')).toBeTruthy();
    expect(placed.get('b')).toBeTruthy();
    expect(placed.get('a')!.anchor === placed.get('b')!.anchor && placed.get('a')!.y === placed.get('b')!.y).toBe(false);
    expect(placed.get('c')!.anchor).not.toBe('start');
  });
  it('names a dot boxed in by others further out, with a leader line to it', () => {
    const box = { left: 0, right: 600, top: 0, bottom: 400 };
    const dots = [0, 1, 2, 3, 4, 5].map(i => ({ key: String(i), label: 'route_frequency', x: 300 + (i % 2) * 8, y: 200 + i * 6 })).concat([{ key: 'below', label: 'on_demand_zones', x: 302, y: 260 }]);
    const placed = placeDotLabels(dots, box);
    expect(placed.size).toBe(dots.length);
    expect([...placed.values()].some(p => p.leader)).toBe(true);
    // No leader line passes another dot (Questions: on_demand_zones's line ran through route_reliability's dot).
    for (const d of dots) {
      const p = placed.get(d.key)!;
      if (!p.leader) continue;
      for (const o of dots) {
        if (o.key === d.key) continue;
        const dx = p.leader.x - d.x, dy = p.leader.y - d.y, len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((o.x - d.x) * dx + (o.y - d.y) * dy) / len2));
        expect(Math.hypot(o.x - (d.x + t * dx), o.y - (d.y + t * dy))).toBeGreaterThanOrEqual(8);
      }
    }
  });
  // CIV-6974 (Questions: "lines from dots cross other dots' names"): the MCP chart's ten tools, all named wherever they were before.
  const TEN = Object.entries({ route_frequency: [2091, 467], list_agencies: [926, 1213], stop_frequency: [613, 653], routes_at_frequency: [485, 165], route_reliability: [392, 598], on_demand_zones: [378, 321], route_history: [293, 362], buses_needed: [291, 239], route_now: [284, 2381], rank_agencies: [271, 817] })
    .map(([key, [x, y]]) => ({ key, label: key, x, y, sentence: '' }));
  const struckNames = (dots: typeof TEN, options: Parameters<typeof scatterLayout>[1]) => {
    const { px, py, labels } = scatterLayout(dots, { xLog: true, labelDots: true, ...options });
    const named = dots.flatMap(p => { const at = labels!.get(p.key); return at ? [{ key: p.key, line: at.leader ? [{ x: px(p.x), y: py(p.y) }, ...(at.bend ? [at.bend] : []), at.leader] : [], r: nameRect(p.label, at) }] : []; });
    const passes = (line: { x: number; y: number }[], r: typeof named[number]['r']) => line.slice(1).some((to, i) => Array.from({ length: 201 }, (_, k) => k / 200).some(t => {
      const at = { x: line[i].x + t * (to.x - line[i].x), y: line[i].y + t * (to.y - line[i].y) };
      return at.x > r.x1 && at.x < r.x2 && at.y > r.y1 && at.y < r.y2;
    }));
    return { named: named.length, struck: named.filter(({ key, line }) => named.some(o => o.key !== key && passes(line, o.r))).map(d => d.key) };
  };
  it('draws no line through another dot\'s name', () => {
    for (const width of [280, 330, 390, 500, 650, 700, 1000]) expect([width, struckNames(CHAT_DOTS, { width, height: 280 }).struck]).toEqual([width, []]);
    for (const width of [312, 503, 640]) expect([width, struckNames(TEN, { width, height: 190, yMin: 0 }).struck]).toEqual([width, []]);
  });
  it('names all ten tools on a tablet and a computer, and most of them on a phone', () => {
    for (const width of [503, 640]) expect([width, struckNames(TEN, { width, height: 190, yMin: 0 }).named]).toEqual([width, 10]);
    expect(struckNames(TEN, { width: 312, height: 190, yMin: 0 }).named).toBeGreaterThanOrEqual(8);
  });
  it('names two dots that sit on each other, where no line can clear the other (CIV-6679)', () => {
    const dots = [{ key: 'a', label: 'main checkout', x: 100, y: 200 }, { key: 'b', label: 'history', x: 102, y: 200 }, { key: 'c', label: 'testing', x: 118, y: 200 }];
    expect(placeDotLabels(dots, { left: 0, right: 340, top: 12, bottom: 206 }).size).toBe(3);
  });
  // CIV-6679: Build stats' chats on Dec 22 (total and output tokens, millions), as the page draws them on phones and wider.
  // On a phone, some have no clear spot, and their pop-ups name them (CIV-6974).
  it('names all 20 Claude chats on a wide screen and most of them on a phone', () => {
    for (const width of [280, 320, 335, 350, 358, 390, 650, 700, 1000]) {
      const { labels } = scatterLayout(CHAT_DOTS, { width, height: 280, xLog: true, labelDots: true });
      expect([width, labels!.size >= (width < 600 ? 15 : CHAT_DOTS.length)]).toEqual([width, true]);
    }
  });
  it('opens each chat\'s pop-up clear of the axis numbers and its own name (CIV-4927, CIV-6747)', () => {
    for (const width of [263, 280, 320, 333, 348, 358, 700, 1000]) {
      const { px, py, labels } = scatterLayout(CHAT_DOTS, { width, height: 280, xLog: true, labelDots: true });
      const namesOf = (p: typeof CHAT_DOTS[number]) => { const at = labels!.get(p.key); return at ? [nameRect(p.label, at)] : []; };
      const boxOf = (p: typeof CHAT_DOTS[number]) => popupPlace({ x: px(p.x), y: py(p.y), names: namesOf(p), texts: [[p.label, 'Total 17.4B, Output 29.3M', '']], width, height: 280 }).box;
      expect([width, CHAT_DOTS.filter(p => boxOf(p).y2 > 280 - 34).map(p => p.key)]).toEqual([width, []]);
      expect([width, CHAT_DOTS.filter(p => { const b = boxOf(p); return namesOf(p).some(n => b.x1 < n.x2 && n.x1 < b.x2 && b.y1 < n.y2 && n.y1 < b.y2); }).map(p => p.key)]).toEqual([width, []]);
    }
  });
  // Critic, at 390 wide with the chart near the top of the screen: the pop-up opened upwards and lost its first lines.
  it('keeps the pop-up on screen, wherever the chart sits on it (CIV-6752)', () => {
    const texts = ['route_history', 'buses_needed', 'trip_time'].map(n => [n, '1,234 calls, 456 ms on average', n === 'trip_time' ? 'How long a trip takes between two stops, by part of the day.' : '']);
    for (const width of [345, 700]) for (const x of [60, width / 2, width - 30]) for (const y of [30, 120, 200]) for (const top of [-300, -60, 0]) {
      const view = { top, bottom: top + 700 };
      const { box } = popupPlace({ x, y, names: [], texts, width, height: 280, view });
      expect([width, x, y, top, box.y1 >= view.top && box.y2 <= view.bottom]).toEqual([width, x, y, top, true]);
      const low = popupPlace({ x, y, names: [], texts, width, height: 280, view: { top: -400, bottom: 290 } }).box;
      expect([width, x, y, low.y2 <= 290]).toEqual([width, x, y, true]);
    }
  });
  // Critic, at 390 wide: the pop-up rose over the panel's title and its "All 30 tools" link (the MCP chart is 190 tall).
  it('never covers what is above the chart, on a short chart too (CIV-6747)', () => {
    const texts = [['route_history', '1,234 calls, 456 ms on average', 'How a route has changed over the years, from History, in each part of the day.'], ['trip_time', '1,234 calls, 456 ms on average', '']];
    for (const width of [326, 700]) for (const x of [60, width / 2, width - 30]) for (const y of [30, 80, 140]) {
      const { box } = popupPlace({ x, y, names: [], texts, width, height: 190, view: { top: -300, bottom: 600 } });
      expect([width, x, y, box.y1 >= 0]).toEqual([width, x, y, true]);
      expect([width, x, y, box.y2 <= 190 - 34 || box.y1 >= 190]).toEqual([width, x, y, true]);
    }
  });
  // Critic, with the chart at the bottom of a phone's screen: no room under it, so the pop-up rose over the title instead.
  it('widens the pop-up rather than cover the title, with the chart at the bottom of the screen (CIV-6747)', () => {
    const texts = [['stop_frequency', '1,234 calls, 456 ms on average, 1.2% failed', 'How often each route comes at a stop, in each part of the day.']];
    for (const width of [326, 700]) for (const x of [60, width / 2, width - 30]) for (const y of [20, 140]) {
      const { box } = popupPlace({ x, y, names: [], texts, width, height: 190, view: { top: -400, bottom: 205 } });
      expect([width, x, y, box.y1 >= 0 && box.y2 <= 205]).toEqual([width, x, y, true]);
    }
  });
  // Critic, at 375 wide: "demo" is drawn 32px wide, was taken for 26, and its pop-up covered its last letter.
  it('takes a name of wide letters to be at least as wide as it is drawn (CIV-6679)', () => {
    const drawn: [string, number][] = [['demo', 32], ['main checkout', 78], ['manager', 51]];
    for (const [label, wide] of drawn) {
      const r = nameRect(label, { x: 100, y: 100, anchor: 'start' });
      expect([label, r.x2 - r.x1 >= wide]).toEqual([label, true]);
    }
  });
  it('names all 10 dots of a tight cluster like the MCP tools plot, none by a line through another dot', () => {
    const box = { left: 40, right: 700, top: 12, bottom: 346 };
    const names = ['route_frequency', 'list_agencies', 'find_route', 'stop_frequency', 'routes_near', 'route_reliability', 'on_demand_zones', 'buses_needed', 'route_history', 'trip_time'];
    const dots = names.map((label, i) => ({ key: label, label, x: i < 3 ? 600 - i * 90 : 262 + (i % 4) * 9, y: i < 3 ? 280 - i * 40 : 300 - (i % 3) * 10 }));
    const placed = placeDotLabels(dots, box);
    expect(placed.size).toBe(names.length);
  });
  // Questions, on the Analytics page: 2-3 dots unnamed and a leader through the route_reliability cluster. The MCP tools' real
  // top 10 (calls, average ms) on the plot as the page draws it (log calls, 380 tall), at the Analytics column's width and
  // narrower: every dot named.
  it('names all 10 MCP tools at the Analytics width and narrower', () => {
    const tools: [string, number, number][] = [['route_frequency', 2091, 467], ['list_agencies', 926, 1213], ['stop_frequency', 613, 653], ['routes_at_frequency', 485, 165], ['route_reliability', 392, 598], ['on_demand_zones', 378, 321], ['route_history', 293, 362], ['buses_needed', 291, 239], ['route_now', 284, 2381], ['rank_agencies', 271, 817]];
    const points = tools.map(([label, x, y]) => ({ key: label, label, x, y, sentence: '' }));
    for (const width of [880, 760, 640]) {
      const { labels } = scatterLayout(points, { width, height: 380, yMin: 0, xLog: true, labelDots: true });
      expect([width, labels!.size]).toEqual([width, tools.length]);
    }
  });
});
