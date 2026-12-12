import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../lib/maplibreWorker';
import { basemapStyle } from '../lib/basemap';
import { BasemapCredit } from './BasemapCredit';
import { AIRPORT_STORY_VIEW } from './AirportStoryMap';
import { AIRPORT_FLIGHTS, airportFlights, NO_TRANSIT_SHARE_BANDS, shareBandOpacity, TRANSIT_ONLY_AIRPORTS } from '../data/airportFlights';
import { AIRPORTS } from '../data/airportHourly';
import { getVehicleColors, type ColorVisionMode } from '../../shared/colors';
import { AIRPORT_FLIGHTS_COPY as C } from '../../shared/researchStories';
import { countText, decimalText } from '../../shared/numberText';

/**
 * CIV-5013: the airport story's flights map. Each US airport is a dot sized by its scheduled flights a week (BTS,
 * September 2026) and coloured by the share with no transit (no bus or train leaves the airport in the hour an arrival
 * lands, or in the hour before a departure takes off): Live's late red, stronger
 * as the share grows, apart from the frequency colours (data/airportFlights.ts); Canadian airports, with no flight data, are hollow ("transit only"). Picking a dot
 * shows its numbers under the map. Same view and basemap as the story's hour-by-hour map (AirportStoryMap).
 */
const percent = (share: number) => `${decimalText(share * 100, 0)}%`;
const pageIsLight = () => document.documentElement.getAttribute('data-theme') !== 'dark';

function collection(): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const byCode = new Map(AIRPORTS.map(a => [a.code, a]));
  const flights = AIRPORT_FLIGHTS.flatMap(f => {
    const a = byCode.get(f.code);
    return a ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [a.lon, a.lat] }, properties: {
      code: f.code, flights: f.flightsPerWeek, opacity: shareBandOpacity(f.noTransitShare ?? 0), transitOnly: false,
    } }] : [];
  });
  const transitOnly = TRANSIT_ONLY_AIRPORTS.map(a => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [a.lon, a.lat] }, properties: { code: a.code, flights: 0, opacity: 0, transitOnly: true } }));
  return { type: 'FeatureCollection', features: [...transitOnly, ...flights.sort((x, y) => y.properties.flights - x.properties.flights)] };
}

export default function AirportFlightsMap({ colorMode }: { colorMode: ColorVisionMode }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pickedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({ container: box.current, style: basemapStyle(pageIsLight(), { labels: false }), bounds: AIRPORT_STORY_VIEW, attributionControl: false, interactive: true });
    map.on('load', () => {
      const css = getComputedStyle(document.documentElement);
      const token = (name: string) => css.getPropertyValue(name).trim();
      map.addSource('flights', { type: 'geojson', data: collection() });
      const late = getVehicleColors('late', colorMode).bg;
      map.addLayer({
        id: 'flights', type: 'circle', source: 'flights',
        paint: {
          // Area grows with flights: the radius follows the square root (the busiest, about 15,000 a week, reads about 18 px).
          'circle-radius': ['case', ['get', 'transitOnly'], 3.5, ['interpolate', ['linear'], ['sqrt', ['get', 'flights']], 0, 3, 125, 18]],
          'circle-color': late,
          'circle-opacity': ['get', 'opacity'],
          'circle-stroke-width': ['case', ['get', 'transitOnly'], 1.25, 0.75],
          'circle-stroke-color': ['case', ['get', 'transitOnly'], token('--text-dim'), late],
          'circle-stroke-opacity': ['case', ['get', 'transitOnly'], 1, 0.9],
        },
      });
      // CIV-5013: the picked airport gets a ring, as the airport story's first map marks its highlighted airport.
      map.addLayer({
        id: 'flights-picked', type: 'circle', source: 'flights', filter: ['==', ['get', 'code'], pickedRef.current ?? ''],
        paint: {
          'circle-radius': ['+', 2, ['case', ['get', 'transitOnly'], 3.5, ['interpolate', ['linear'], ['sqrt', ['get', 'flights']], 0, 3, 125, 18]]],
          // An empty fill: circle-opacity leaves the ring (circle-stroke-opacity) as it is.
          'circle-opacity': 0, 'circle-stroke-width': 2, 'circle-stroke-color': token('--text-primary'),
        },
      });
      mapRef.current = map;
      map.on('click', 'flights', e => setPicked(String(e.features?.[0]?.properties?.code ?? '')));
      map.on('mouseenter', 'flights', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'flights', () => { map.getCanvas().style.cursor = ''; });
    });
    return () => { mapRef.current = null; map.remove(); };
  }, [colorMode]);

  useEffect(() => {
    pickedRef.current = picked;
    const map = mapRef.current;
    if (map?.getLayer('flights-picked')) map.setFilter('flights-picked', ['==', ['get', 'code'], picked ?? '']);
  }, [picked]);

  const airport = picked ? airportFlights(picked) : undefined;
  const name = picked ? AIRPORTS.find(a => a.code === picked)?.name : undefined;
  const bands = [0, ...NO_TRANSIT_SHARE_BANDS];
  return (
    <figure className="w-full">
      <div ref={box} className="aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[var(--border-primary)]" role="img" aria-label={C.intro} />
      <figcaption className="mt-3 space-y-2 text-sm text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-semibold text-[var(--text-primary)]">{C.legendTitle}</span>
          {bands.map((min, i) => (
            <span key={min} className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-full border" style={{ background: getVehicleColors('late', colorMode).bg, borderColor: getVehicleColors('late', colorMode).bg, opacity: shareBandOpacity(i < NO_TRANSIT_SHARE_BANDS.length ? NO_TRANSIT_SHARE_BANDS[i] : 1) }} />
              {i < NO_TRANSIT_SHARE_BANDS.length ? `${percent(min)}–${percent(NO_TRANSIT_SHARE_BANDS[i])}` : `${percent(min)}+`}
            </span>
          ))}
          <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-full border border-[var(--text-dim)]" />{C.transitOnly}</span>
        </div>
        <p aria-live="polite">
          {airport && name
            ? <><b className="text-[var(--text-primary)]">{name}</b>: {C.flightsPerWeek(countText(Math.round(airport.flightsPerWeek)))}, {C.shareLine(percent(airport.noTransitShare ?? 0))}. {C.weekdayLine(countText(Math.round(airport.noTransitArrivals.wk)), countText(Math.round(airport.noTransitDepartures.wk)))}.</>
            : picked && name ? <><b className="text-[var(--text-primary)]">{name}</b>: {C.transitOnly}.</> : C.pickHint}
        </p>
        <p>{C.source} <BasemapCredit /></p>
      </figcaption>
    </figure>
  );
}
