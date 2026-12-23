import React from 'react';
import type { TimePeriod } from '../../../../shared/cardTypes';
import type { CardRow, CardRowDisplay } from '../../../../shared/routeCardRowTypes';
import CardFigureRow from '../CardFigureRow';

const wordsOf = ({ value, limitedLabel }: CardRowDisplay) => (value.isLimited ? limitedLabel : value.headwayLabel) ?? '';

/**
 * CIV-6914: a row keeps room for the longest words it can read while a chart hour is hovered, so the card never moves under the
 * pointer. Each longer reading is laid out unseen in the row's own place, in the row's own layout.
 */
export function RowHoverRoom({ label, atRest, readings, estimatedOf, children }: {
  label: string;
  atRest: CardRowDisplay;
  readings: CardRow['hoverReadings'];
  estimatedOf?: (text: string, part?: TimePeriod) => readonly number[] | undefined;
  children: React.ReactNode;
}) {
  const longer = (readings ?? []).filter((r, i, all) => wordsOf(r.display).length > wordsOf(atRest).length
    && all.findIndex(other => wordsOf(other.display) === wordsOf(r.display)) === i);
  if (longer.length === 0) return <>{children}</>;
  return (
    <div className="grid [&>*]:[grid-area:1/1] [&>*]:min-w-0">
      {children}
      {longer.map(({ period, display: { value, limitedLabel, valueEnd } }) => (
        <div key={period} className="invisible pointer-events-none" aria-hidden="true" data-testid="row-hover-room">
          <CardFigureRow
            labelWeight="regular"
            valueEnd={valueEnd}
            label={label}
            headway={value.headway}
            limitedLabel={limitedLabel}
            headwayLabel={value.headwayLabel}
            estimatedTimes={estimatedOf?.(value.headwayLabel ?? '', period)}
            trunkHeadway={value.trunkHeadway}
            limited={value.isLimited}
          />
        </div>
      ))}
    </div>
  );
}
