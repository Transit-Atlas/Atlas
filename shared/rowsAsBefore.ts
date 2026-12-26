import type { ShapeProperties } from './cardTypes';

/**
 * CIV-6775: a card that can't tell its buses' trips is built again from copies of its lines marked to read as before. What is written onto a
 * line afterwards (the map's steady number, its faded mark) has to reach the line itself, never the copy (MBTA's Hingham/Hull ferry, weekday
 * PM peak: "every 48 min" read "Irregular", and the map lost its colour).
 */
const lineOfCopy = new WeakMap<ShapeProperties, ShapeProperties>();

/** A copy of a line that reads as it did before rows gave their trips. A stamped figure may come from today's rules, so it isn't kept. */
export function copyAsBefore(line: ShapeProperties): ShapeProperties {
  const copy = { ...line, withoutTripWords: true as const, directionReading: undefined };
  lineOfCopy.set(copy, line);
  return copy;
}

/** The line a copyAsBefore copy was made from; any other line is itself. */
export const lineItself = (line: ShapeProperties): ShapeProperties => lineOfCopy.get(line) ?? line;
