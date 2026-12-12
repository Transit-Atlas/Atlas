import flights from './airport-flights.json';
import { AIRPORTS, type AirportDay } from './airportHourly';

/**
 * CIV-5013 (Ryan picked the BTS option, 2026-12-10): each US airport's scheduled domestic flights, from the BTS Reporting
 * Carrier On-Time Performance data for September 2026 (Transit-Atlas/Atlas-Airports, code/flights_bts.py; US government
 * data, cited as the source). Terms (checked 2026-12-11): the on-time data's data.gov record lists the US public-domain
 * label (http://www.usa.gov/publicdomain/label/1.0/; catalog.data.gov/dataset/u-s-marketing-air-carriers-on-time-performance),
 * as for US government works under 17 U.S.C. 105; DOT asks that the source be cited, which the story's source line does. Canadian airports have no flight data: the map shows them as transit only.
 */
export interface AirportFlights {
  code: string;
  name: string;
  flightsPerWeek: number;
  /** 0–1: the share of the week's scheduled flights with no transit: no bus or train leaves the airport in the hour an arrival
   *  lands, or in the hour before a departure takes off (Atlas-Airports README). */
  noTransitShare: number | null;
  noTransitArrivals: Record<AirportDay, number>;
  noTransitDepartures: Record<AirportDay, number>;
}

export const AIRPORT_FLIGHTS = (flights.airports as AirportFlights[]).filter(a => a.flightsPerWeek > 0);
export const AIRPORT_FLIGHTS_SOURCE = flights.source as { dataset: string; month: string; url: string; retrieved: string };
const BY_CODE = new Map(AIRPORT_FLIGHTS.map(a => [a.code, a]));
export const airportFlights = (code: string): AirportFlights | undefined => BY_CODE.get(code);
/** Airports on the story map with no flight data (Canada, and US airports with no reporting carrier). */
export const TRANSIT_ONLY_AIRPORTS = AIRPORTS.filter(a => !BY_CODE.has(a.code));

/**
 * The share bands the map colours by (CIV-5013, after Questions' review: a palette clearly apart from the frequency
 * tiers): one colour, Live's late red (getVehicleColors('late'), so colour-vision mode gets its own), stronger as more
 * of an airport's flights fall when no transit runs. The bands' upper limits, then the opacity of each band.
 */
export const NO_TRANSIT_SHARE_BANDS = [0.05, 0.15, 0.3, 0.5] as const;
const BAND_OPACITY = [0.18, 0.38, 0.58, 0.78, 1] as const;
export function shareBandOpacity(share: number): number {
  const i = NO_TRANSIT_SHARE_BANDS.findIndex(max => share <= max);
  return BAND_OPACITY[i < 0 ? BAND_OPACITY.length - 1 : i];
}
