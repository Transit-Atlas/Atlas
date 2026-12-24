/** Whole days as numbers, in UTC, for calendar math on YYYYMMDD dates. Moved from pipeline/service-days/days.ts, which sets the process's time zone when loaded, so the MCP can read them too (CIV-7084). */
export function dayNumber(ymd: string): number {
  return Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))) / 86400000;
}
export function ymdOf(day: number): string {
  const d = new Date(day * 86400000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}
/** 0 = Monday ... 6 = Sunday. */
export function dayIndex(day: number): number {
  return (new Date(day * 86400000).getUTCDay() + 6) % 7;
}
