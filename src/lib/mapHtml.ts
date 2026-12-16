import { STATUS_COLORS, getVehicleColors, type ColorVisionMode } from '../../shared/colors';
import { routeLabels, withToPrefix } from '../../shared/format';
import { replacementBusText } from '../../shared/headsignDisplay';
import { delayLabel } from '../../shared/vehicleCardModel';
import type { LiveVehicle } from '../context/LiveVehiclesMapOverlay';
import { escapeHtml } from './escapeHtml';
import { speedText } from '../../shared/unitText';
import { vehicleHeading } from '../../shared/liveHeading';

/** CIV-5431: the heading arrow on a vehicle marker, sized for the dot or the labelled pill; none where the heading is unknown. */
function headingArrowHtml(heading: number | null, color: string, size: { top: number; origin: number; half: number; tall: number }): string {
  if (heading === null) return '';
  return `<div style="position: absolute; top: ${size.top}px; left: 50%; transform: translateX(-50%) rotate(${heading}deg); transform-origin: 50% ${size.origin}px; width: 0; height: 0; border-left: ${size.half}px solid transparent; border-right: ${size.half}px solid transparent; border-bottom: ${size.tall}px solid ${color};"></div>`;
}

/** CIV-5431: the one marker shell; `shape` is the dot's or the pill's size, `text` the pill's lettering, both styles in order. */
function markerShellHtml(colors: { bg: string; border: string }, shape: string, text: string, inner: string): string {
  return `<div class="live-vehicle-marker" style="position: relative; display: inline-flex; align-items: center; justify-content: center; ${shape} background: ${colors.bg}; border: 1.5px solid ${colors.border}; ${text}cursor: pointer;">${inner}</div>`;
}

export function VehicleMarkerHtml(vehicle: LiveVehicle, hideText: boolean = false): string {
  const colors = STATUS_COLORS[vehicle.status];
  // CIV-5304: the one marker heading (feed bearing, else its shape's, else its movement); null draws no arrow.
  const heading = vehicleHeading(vehicle);
  if (hideText) {
    return markerShellHtml(colors, 'width: 9px; height: 9px; border-radius: 50%;', '', headingArrowHtml(heading, colors.border, { top: -4, origin: 8, half: 2.5, tall: 4 }));
  }
  return markerShellHtml(
    colors,
    'min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px;',
    "color: white; font-size: 9px; font-weight: 900; font-family: 'Inter', ui-sans-serif, sans-serif; white-space: nowrap; ",
    `${escapeHtml(vehicle.routeShortName)}${headingArrowHtml(heading, colors.border, { top: -5, origin: 16, half: 4, tall: 6 })}`,
  );
}

/** The Live map's hover tooltip for a vehicle dot. GTFS-RT text must be escaped before innerHTML. */
export function vehicleTooltipHtml(v: LiveVehicle, colorMode: ColorVisionMode = 'default'): string | null {
  if (!v.routeShortName) return null;
  // The same schedule text and colour as the Live cards (vehicleCardModel delayLabel, colors getVehicleColors).
  const label = delayLabel(v);
  const color = v.status === 'no_data' ? 'var(--text-muted)' : getVehicleColors(v.status, colorMode).border;
  // The route named as the route list names it (number and name, no "Route" word): routeLabels is the shared naming.
  const parts = routeLabels({ shortName: v.routeShortName, longName: v.displayName || null, agencySlug: v.agencySlug });
  const routeLabel = escapeHtml([parts.primary, parts.secondary].filter(Boolean).join(' '));
  // Where it is going, in the vehicle card's own words (withToPrefix): "to Spadina", never a bare place name.
  const destination = v.headsign?.trim() ? withToPrefix(v.headsign.trim()) : '';
  const replacement = replacementBusText(v.replacementBus) ?? '';
  const headsign = escapeHtml([destination, replacement].filter(Boolean).join(' · '));
  const speed = v.speedKmh != null ? escapeHtml(speedText(v.speedKmh)) : null;
  return `
    <div style="font-family:'Inter',ui-sans-serif,sans-serif;padding:8px 10px;min-width:130px;line-height:1.4;">
      <div style="font-size:9px;font-weight:800;color:var(--text-dim);">${routeLabel}</div>
      ${headsign ? `<div style="font-size:11px;font-weight:700;color:var(--text-primary);margin-top:2px;">${headsign}</div>` : ''}
      ${speed != null ? `<div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px;"><span style="font-size:9px;color:var(--text-dim);font-weight:600;">Speed</span><span style="font-size:10px;font-weight:800;color:var(--text-primary);">${speed}</span></div>` : ''}
      ${label ? `<div style="display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--border-primary);padding-top:5px;margin-top:6px;"><span style="font-size:9px;color:var(--text-dim);font-weight:600;">Status</span><span style="font-size:10px;font-weight:800;color:${color};">${escapeHtml(label)}</span></div>` : ''}
    </div>`;
}
