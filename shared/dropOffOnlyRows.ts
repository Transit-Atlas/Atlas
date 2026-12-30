import type { ShapeProperties } from './cardTypes';
import type { PeriodKey } from './config';

/**
 * Rows whose count includes a bus that, once the part of the day starts, only lets people off (Strategy, 2026-12-24): NJ Transit 551 to
 * Philadelphia GP Outlets, weekday late, counts 2, and one can be boarded. The data doesn't mark those stops, so these rows read as they did
 * before trip counts. agency::route id::direction|day|part of the day, read against their timetables. Each is also in
 * scripts/audit/codeExceptions.ts. All of it goes when CIV-6453 leaves such buses out of the counts.
 */
export const COUNTS_DROP_OFF_ONLY: ReadonlySet<string> = new Set([
  'capmetro::990::1|Weekday|amPeak', 'cowichan::66-COW::1|Weekday|amPeak', 'cttransit::16460::1|Saturday|late',
  'mta-bus-company::BM3::0|Weekday|late', 'mta-bus-company::QM15::1|Weekday|evening', 'mta-bus-company::QM2::0|Saturday|late',
  'mta-bus-company::QM6::0|Saturday|late', 'nice::n6X::0|Weekday|evening', 'njt::149::0|Weekday|late', 'njt::27::0|Weekday|pmPeak',
  'njt::98::0|Weekday|evening', 'nyct-bus-brooklyn::X38::1|Weekday|evening', 'rtd-denver::AB2::0|Weekday|evening',
]);

/** Whether this row's count in the period is known to include a bus nobody can board. */
export function countsDropOffOnlyBus(d: ShapeProperties, period: PeriodKey): boolean {
  return COUNTS_DROP_OFF_ONLY.has(`${d.agencySlug}::${d.routeId}::${d.directionId}|${d.day}|${period}`);
}
