/**
 * A stop-position name as a destination: "EB Wellness before Willow" -> "Wellness & Willow", "South Strip Transit Terminal
 * Bay 6" -> "South Strip Transit Terminal". Drops a leading direction code and a trailing bay, and joins "X before/after Y"
 * as "X & Y". Anything else is kept as written ("Harry Reid Intl Airport Zero Level", "LV Blvd at Fremont St Experience").
 */
export function lastStopDestination(stopName: string): string {
  let name = stopName.trim();
  name = name.replace(/^(NB|SB|EB|WB)\s+/i, '');
  name = name.replace(/\s+Bay\s+\d+[A-Z]?$/i, '');
  // CIV-5134 (#1528, UTA 223): a bay in brackets, lettered or numbered: "North Temple Station (Bay B)".
  name = name.replace(/\s*\(Bay\s+[A-Z0-9]{1,3}\)$/i, '');
  name = name.replace(/\s+(before|after)\s+/i, ' & ');
  // CIV-4020 (LADOT): a stop name's notes for riders aren't part of the place: "(Northbound)", "(Arriving)", a trailing
  // "Arrive", a stop code in brackets "(4244)", and the dash left after "Patsaouras Transit Plaza - Bay 3".
  name = name.replace(/\s*\((?:(?:north|south|east|west)bound|arriv(?:e|ing|al)s?)\)/gi, '');
  name = name.replace(/\s+arriv(?:e|ing|al)s?$/i, '');
  name = name.replace(/\s*\(#?\d+\)/g, '');
  name = name.replace(/\s*[-–/]+\s*$/, '');
  return name.trim() || stopName.trim();
}
