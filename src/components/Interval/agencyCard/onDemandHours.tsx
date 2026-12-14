import React from 'react';
import type { Agency } from '../../../App';
import type { DayType } from '../../../hooks/useIntervalStats';
import { SPARKLINE_HOUR_LABELS } from '../../../../shared/config';
import { SPARKLINE_END_HOUR, SPARKLINE_START_HOUR } from '../../../../shared/rules/periods';
import {
  formatOnDemandHoursLines,
  formatOnDemandHoursRange,
  resolveOnDemandZone,
  type OnDemandAvailability,
} from '../../../../shared/onDemandAvailability';

export interface OnDemandZoneHoursRow {
  zoneId: string;
  serviceHours?: string;
  availability?: OnDemandAvailability;
}

/**
 * The whole-service card's zone rows (Ryan, 2026-11-11: "one row per zone, each clickable"): when a service has no
 * hours of its own and sets them zone by zone (RTD FlexRide, C-TRAN, Edmonton), every drawn zone of that service is
 * listed by name with its hours. Empty when the service has its own hours or no zone sets any.
 */
export function onDemandZoneHoursRows(service: NonNullable<Agency['onDemandServiceArea']>): OnDemandZoneHoursRow[] {
  if (service.availability || service.serviceHours) return [];
  const names = new Set<string>();
  for (const feature of service.features) {
    const name = (feature.properties as { areaName?: string } | undefined)?.areaName;
    if (name) names.add(name);
  }
  const rows: OnDemandZoneHoursRow[] = [];
  for (const name of names) {
    const zone = resolveOnDemandZone(service, name);
    if (!zone.sameServiceAsParent) continue;
    rows.push({ zoneId: name, serviceHours: zone.serviceHours, availability: zone.availability });
  }
  if (!rows.some(row => row.availability || row.serviceHours)) return [];
  return rows.sort((a, b) => a.zoneId.localeCompare(b.zoneId));
}

/** Separate services that own some zones (e.g. Hamilton Trans-Cab beside myRide), listed once each. */
export function otherZoneServices(service: NonNullable<Agency['onDemandServiceArea']>): { serviceName: string; serviceHours?: string; availability?: OnDemandAvailability }[] {
  const seen = new Map<string, { serviceHours?: string; availability?: OnDemandAvailability }>();
  for (const zone of Object.values(service.zoneMetadata ?? {})) {
    if (zone.serviceName && zone.serviceName !== service.serviceName && !seen.has(zone.serviceName)) {
      seen.set(zone.serviceName, { serviceHours: zone.serviceHours, availability: zone.availability });
    }
  }
  return [...seen].map(([serviceName, hours]) => ({ serviceName, ...hours }));
}

/** What both on-demand hours views take: structured hours, the agency's own wording, the selected day. */
interface OnDemandHoursProps {
  availability?: OnDemandAvailability;
  serviceHours?: string;
  day?: DayType;
  className: string;
}

/**
 * Hours built from structured availability; the line covering the selected
 * day is bold. Falls back to the agency's own wording, unbolded, when no
 * structured hours exist.
 */
/** CIV-5046: the selected day's line, bold, in both the text and the rows. */
const SELECTED_DAY = 'font-bold text-[var(--text-primary)]';
const isSelectedDay = (line: { dayTypes: readonly string[] }, day: OnDemandHoursProps['day']) => !!day && line.dayTypes.includes(day);

/** The agency's own wording, unbolded, when no structured hours exist. */
function ownWording(serviceHours: OnDemandHoursProps['serviceHours'], className: OnDemandHoursProps['className']) {
  return serviceHours ? <p className={className}>{serviceHours}</p> : null;
}

/**
 * CIV-5431: both views' start, the hours lines, or the agency's own wording in their place where there are none, so the
 * two components no longer repeat the same opening.
 */
function hoursOrWording(props: OnDemandHoursProps): { lines: ReturnType<typeof formatOnDemandHoursLines>; wording?: undefined } | { lines?: undefined; wording: React.ReactElement | null } {
  const lines = formatOnDemandHoursLines(props.availability);
  return lines.length ? { lines } : { wording: ownWording(props.serviceHours, props.className) };
}

export function OnDemandHoursText(props: OnDemandHoursProps) {
  const { lines, wording } = hoursOrWording(props);
  if (!lines) return wording;
  const { day, className } = props;
  return (
    <>
      {lines.map(line => (
        <p
          key={line.text}
          className={`${className} ${isSelectedDay(line, day) ? SELECTED_DAY : ''}`}
        >
          {line.text}
        </p>
      ))}
    </>
  );
}

/** The hours rows' scale: 6 a.m. to 2 a.m. like the route card's chart, stretched for service outside it. */
const HOURS_SCALE_START = SPARKLINE_START_HOUR + 1;
const HOURS_SCALE_END = SPARKLINE_END_HOUR;
// The route card chart's hour labels ("6 AM"), never a hand-typed copy (CIV-4005).
const HOURS_TICKS: [number, string][] = Object.entries(SPARKLINE_HOUR_LABELS).map(([hour, label]) => [Number(hour), label]);

/**
 * Service hours as rows (CIV-964, Ryan's variant C): one row per group of days with the same hours, its days, a bar
 * on a shared day scale and the times in words; the row covering the selected day is bold. Falls back to the agency's
 * own wording when no structured hours exist.
 */
export function OnDemandHoursRows(props: OnDemandHoursProps) {
  const { lines, wording } = hoursOrWording(props);
  if (!lines) return wording;
  const { day } = props;
  const windows = lines.flatMap(line => line.windows);
  const start = Math.min(HOURS_SCALE_START, ...windows.map(w => Math.floor(w.startHour)));
  const end = Math.max(HOURS_SCALE_END, ...windows.map(w => Math.ceil(w.endHour)));
  const pct = (hour: number) => ((hour - start) / (end - start)) * 100;
  return (
    <div className="mt-1 grid grid-cols-[3.5rem_1fr] gap-x-2 text-xs leading-snug" data-testid="on-demand-hours-rows">
      {lines.map(line => {
        const tone = isSelectedDay(line, day) ? SELECTED_DAY : 'text-[var(--text-muted)]';
        return (
          <React.Fragment key={line.text}>
            {/* The days line up with the bar: a line box the bar's height. */}
            <span className={`mt-1.5 whitespace-nowrap leading-[0.625rem] ${tone}`}>{line.days}</span>
            <div className="mt-1.5 min-w-0">
              {line.windows.length > 0 ? (
                <>
                  <div className="relative h-2.5 rounded-full bg-[var(--bg-stat)]" aria-hidden="true">
                    {line.windows.map(w => (
                      <span
                        key={`${w.startHour}-${w.endHour}`}
                        className="absolute inset-y-0 rounded-full bg-[var(--hours-band)]"
                        style={{ left: `${pct(w.startHour)}%`, width: `${pct(w.endHour) - pct(w.startHour)}%` }}
                      />
                    ))}
                  </div>
                  {/* Each time range stays whole; a list of them wraps between ranges. */}
                  <p className={`mt-0.5 ${tone}`}>
                    {line.windows.map((w, i) => (
                      <React.Fragment key={`${w.startHour}-${w.endHour}`}>
                        {i > 0 && ', '}
                        <span className="whitespace-nowrap">{formatOnDemandHoursRange(w)}</span>
                      </React.Fragment>
                    ))}
                  </p>
                </>
              ) : (
                // No bar for a day with no service, just the words (as in the picked mockup).
                <p className={`leading-[0.625rem] ${tone}`}>{line.times}</p>
              )}
            </div>
          </React.Fragment>
        );
      })}
      <span />
      <div className="relative mt-1.5 mb-1.5 h-3 text-2xs text-[var(--text-dim)]" aria-hidden="true">
        {HOURS_TICKS.map(([hour, label]) => (
          <span key={hour} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${pct(hour)}%` }}>{label}</span>
        ))}
      </div>
    </div>
  );
}
