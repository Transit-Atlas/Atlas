/** Adds one service window to target[day], skipping a duplicate and keeping the day's windows sorted (shared by the GTFS-Flex builders). */
export function addWindow(target, day, startHour, endHour) {
  const windows = target[day] ?? [];
  if (!windows.some(window => window.startHour === startHour && window.endHour === endHour)) {
    windows.push({ startHour, endHour });
    windows.sort((a, b) => a.startHour - b.startHour || a.endHour - b.endHour);
  }
  target[day] = windows;
}
