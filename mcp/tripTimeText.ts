// CIV-4326 (#2222): trip_time answers one direction per call. A model asked "each way" called it once and then said the
// tool found no trip the other way; the description and every answer now say what one call covers.
export const TRIP_TIME_ONE_WAY = 'One direction only: trips that leave from_stop and later reach to_stop. For the other way, call trip_time again with the stops swapped.';
