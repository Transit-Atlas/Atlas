import type { Agency } from '../App';
import { AGENCY_BBOX_PAD } from '../../shared/rules/limits';

/** An agency's [south, west, north, east]: its drawn bbox, else its centre padded by AGENCY_BBOX_PAD. */
export function getAgencyBbox(agency: Agency): [number, number, number, number] {
  if (agency.bbox) return agency.bbox;
  const [lat, lon] = agency.center;
  return [
    lat - AGENCY_BBOX_PAD.lat,
    lon - AGENCY_BBOX_PAD.lon,
    lat + AGENCY_BBOX_PAD.lat,
    lon + AGENCY_BBOX_PAD.lon,
  ];
}
