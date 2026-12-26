/** Where the recorder saves an agency's counted hour (shared/liveTripsToday.ts). Apart, so shared/liveSlotFiles.ts can read it without that file's analysis. */
export const hourTripsKey = (slug: string, hourStartSec: number): string =>
  `hour-trips/${slug}/${new Date(hourStartSec * 1000).toISOString().slice(0, 10)}/${hourStartSec}.json`;
