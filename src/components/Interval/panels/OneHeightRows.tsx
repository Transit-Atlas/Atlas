import React from 'react';
import { SPARKLINE_HOURS } from '../../../../shared/config';
import type { CardRow, CardGroup, RouteCardModel } from '../../../../shared/routeCardRowTypes';
import { sharedShownFigure } from '../../../../shared/routeCardRows';
import type { HeldSize } from '../../../utils/heldLayout';
import { SidebarCardList } from '../cardUi';

/** Each row's size before pointing, by the row's place on the card, shared by the rows on screen and their unseen copies. */
export type HeldSizes = Map<string, React.RefObject<HeldSize | null>>;
export function heldSizeOf(sizes: HeldSizes | undefined, key: string): React.RefObject<HeldSize | null> | undefined {
  if (!sizes) return undefined;
  if (!sizes.has(key)) sizes.set(key, { current: null });
  return sizes.get(key);
}

/** The hours to draw: one for each different set of words the rows give. */
export function hoursWithOwnWords(model: Pick<RouteCardModel, 'groups'>): number[] {
  const words = (row: CardRow, hour: number) => {
    if (row.night) return null;
    const { value: v, limitedLabel, valueEnd } = row.display(hour);
    return [v.headway, v.headwayLabel, v.trunkHeadway, v.isLimited, v.displayH, v.tripCount, limitedLabel, valueEnd];
  };
  const at = (group: CardGroup, hour: number) => [group.shared && sharedShownFigure(group.shared, hour), group.rows.map(row => words(row, hour))];
  const seen = new Map(SPARKLINE_HOURS.map(hour => [JSON.stringify(model.groups.map(group => at(group, hour))), hour] as const));
  return [...seen.values()];
}

/**
 * CIV-6952 (Ryan, 2026-10-20: "The panel changes size depending on where i hover in the sparkline which isnt ideal"): while an
 * hour of the chart is pointed at, the card keeps the height of its tallest hour. Every hour's rows are drawn unseen behind the
 * ones on screen, so the height comes from their own words at the card's own width. `spacerRef` goes on the card's last element,
 * so the spare space sits at the card's bottom and never between its rows.
 */
export function OneHeightRows({ model, hoveredHour, spacerRef, rowsAt }: {
  model: RouteCardModel;
  hoveredHour: number | null;
  spacerRef: React.RefObject<HTMLDivElement | null>;
  /** The rows as they read at an hour; `copy` is true for the unseen ones. */
  rowsAt: (hour: number | null, sizes: HeldSizes, copy: boolean) => React.ReactNode;
}) {
  const [sizes] = React.useState<HeldSizes>(() => new Map());
  const rowsRef = React.useRef<HTMLDivElement>(null);
  const copiesRef = React.useRef<HTMLDivElement>(null);
  const kept = React.useRef(0);
  const pointing = hoveredHour != null;
  const hours = React.useMemo(() => (pointing ? hoursWithOwnWords(model) : []), [pointing, model]);

  // Before the browser paints, so no hour is ever seen at another height. Pressing an hour opens its part of the day while
  // still pointing, so the tallest height so far is kept until the pointer leaves.
  React.useLayoutEffect(() => {
    const spacer = spacerRef.current, rows = rowsRef.current, card = spacer?.parentElement;
    if (!spacer || !rows || !card) return;
    spacer.style.height = '';
    if (!pointing) { kept.current = 0; return; }
    const heightOf = (el: Element) => el.getBoundingClientRect().height;
    const shown = heightOf(rows), tallest = Math.max(shown, ...[...(copiesRef.current?.children ?? [])].map(heightOf));
    const now = heightOf(card);
    kept.current = Math.max(kept.current, now - shown + tallest);
    spacer.style.height = `${kept.current - now}px`;
  });

  return (
    // Drawn with no rows too (72L overnight, which says only "No trips"): pressing such an hour must not forget the height kept so far.
    <div className="relative" hidden={model.groups.length === 0}>
      <div ref={rowsRef}><SidebarCardList>{rowsAt(hoveredHour, sizes, false)}</SidebarCardList></div>
      {pointing && (
        <div ref={copiesRef} aria-hidden="true" data-testid="hour-copies" className="invisible pointer-events-none absolute inset-x-0 top-0 h-0 overflow-hidden">
          {hours.map(hour => <SidebarCardList key={hour}>{rowsAt(hour, sizes, true)}</SidebarCardList>)}
        </div>
      )}
    </div>
  );
}
