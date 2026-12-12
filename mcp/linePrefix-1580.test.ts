import { describe, expect, it } from 'vitest';
import { findRoute } from './atlasData/routes';

// Transit-Atlas/Atlas-Internal#1580 (CIV-5139): route_frequency answered "no route matching" for "SkyTrain Expo Line"; a line
// named with its system's name in front (the hosted names, 2026-12-11) finds the line, and only where nothing else matched.
const route = (shortName: string, longName: string | null, mode = 'Bus', name = longName && !shortName ? longName : shortName) => ({ shortName, name, longName, mode });

describe('a line named with its system in front (#1580)', () => {
  const translink = [route('', 'Expo Line', 'Subway/Metro'), route('', 'Millennium Line', 'Subway/Metro'), route('', 'Canada Line', 'Subway/Metro'), route('123', 'Canada Way'), route('99', 'UBC/Commercial-Broadway')];
  const metro = [route('', 'Metro A Line', 'Light rail'), route('', 'Metro E Line', 'Light rail'), route('', 'Metro B Line', 'Subway/Metro'), route('720', 'Santa Monica - Commerce')];
  const calgary = [route('201', 'Red Line - Somerset - Bridlewood/Tuscany CTrain', 'Light rail'), route('202', 'Blue Line - Saddletowne/69 Street CTrain', 'Light rail'), route('3', 'Elbow Drive')];
  const oc = [route('1', "Blair ↔ Tunney's Pasture", 'Light rail'), route('2', 'Bayview ↔ Limebank', 'Light rail'), route('7', 'Carleton')];
  const sound = [route('1 Line', 'Lynnwood - Federal Way', 'Light rail'), route('2 Line', 'South Bellevue - Redmond Technology', 'Light rail')];

  it('finds the line by its full name with the system in front', () => {
    expect(findRoute(translink, 'SkyTrain Expo Line')?.name).toBe('Expo Line');
    expect(findRoute(translink, 'SkyTrain Millennium Line')?.name).toBe('Millennium Line');
    expect(findRoute(translink, 'SkyTrain Canada Line')?.name).toBe('Canada Line');
    expect(findRoute(metro, 'Metro Rail E Line')?.name).toBe('Metro E Line');
    expect(findRoute(calgary, 'CTrain Red Line')?.shortName).toBe('201');
    expect(findRoute(oc, 'O-Train Line 1')?.shortName).toBe('1');
    expect(findRoute(sound, 'Link 1 Line')?.shortName).toBe('1 Line');
  });

  it('leaves what already matched alone, and finds nothing where the rest names no one route', () => {
    expect(findRoute(translink, 'Canada Line')?.name).toBe('Canada Line');
    expect(findRoute(translink, 'Expo Line')?.name).toBe('Expo Line');
    expect(findRoute(metro, 'E Line')?.name).toBe('Metro E Line');
    expect(findRoute(translink, 'SkyTrain Evergreen Line')).toBeNull();
    expect(findRoute(metro, 'Metro Rail Line')).toBeNull();
  });
});
