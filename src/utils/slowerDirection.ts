import { SPARKLINE_HOURS } from '../../shared/config';
import { median } from '../../shared/segmentStats';
import type { HeadwayByHour } from '../hooks/useAgencyData';

/**
 * The direction the full-day view opens on: the slower one overall, i.e. the
 * longest typical (median) hourly headway, then the longer average headway.
 * Full ties keep the first direction. CIV-4264: moved out of HeadwaySparkline.tsx, which re-exports it.
 */
export function slowerDirectionKey(options: { key: string; byHour: HeadwayByHour }[] | undefined): string | null {
  let best: { key: string; typical: number; mean: number } | null = null;
  for (const option of options ?? []) {
    const values = SPARKLINE_HOURS.map(h => option.byHour[h]).filter((v): v is number => v != null && v > 0);
    if (values.length === 0) continue;
    const typical = median(values)!;
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    if (!best || typical > best.typical || (typical === best.typical && mean > best.mean)) {
      best = { key: option.key, typical, mean };
    }
  }
  return best?.key ?? options?.[0]?.key ?? null;
}
