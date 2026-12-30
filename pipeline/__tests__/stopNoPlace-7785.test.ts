/** CIV-7785: a stop with no location is left off the map and named in the log; it never stops the map build. */
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { buildSearchStops } from '../searchIndex';
import { readFileSync } from 'node:fs';
import { stopPointsOf } from '../../shared/agencyPlace';
import { stopPlace } from '../../shared/stopPlace';
import { stopsJsonPoints } from '../agencyIdentity';
import { placeStopsAtParent } from '../noLocationStops';
import { stopTileFeatures } from '../stopTileFeatures';
import { resolve } from 'node:path';
import { zipDir } from './fixtureZip';

describe('a stop with no location', () => {
  /** The TTC 305 fixture with stop 1759 turned into a boarding area with no location, under `parent`. */
  async function stopsWithParent(parent: string, locationType = '4') {
    const zip = await JSZip.loadAsync(await zipDir(resolve(__dirname, 'fixtures/ttc-305-absorbed-stops')));
    const [head, ...rows] = (await zip.file('stops.txt')!.async('string')).trim().split(/\r?\n/);
    const cols = head.split(','), at = (c: string) => cols.indexOf(c);
    const out = rows.map(l => {
      const c = l.split(',');
      if (c[at('stop_id')] !== '1759') return l;
      c[at('stop_lat')] = ''; c[at('stop_lon')] = ''; c[at('location_type')] = locationType; c[at('parent_station')] = parent;
      return c.join(',');
    });
    zip.file('stops.txt', [head, ...out].join('\n'));
    const said: string[] = [];
    const result = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), m => said.push(m), { slug: 'ttc' });
    return { stops: JSON.parse(result.stopsJson), said };
  }

  it('takes its parent stop\'s place when a trip names a boarding area', async () => {
    const { stops, said } = await stopsWithParent('986');
    expect(stops['1759']).toMatchObject({ lat: 43.651921, lon: -79.447458 });
    expect(said).toContainEqual(expect.stringContaining('1 stop(s) with no location placed at their parent stop: 1759'));
  });

  it('still fails the feed check when an ordinary stop has none, parent or not', async () => {
    await expect(stopsWithParent('986', '0')).rejects.toThrow(/GTFS validation failed/);
  });

  it('with no parent in the feed, passes the feed check and is left off the map', async () => {
    const { stops } = await stopsWithParent('not-there');
    expect(stops['1759']).toMatchObject({ lat: null, lon: null });

    const said: string[] = [];
    const features = stopTileFeatures('ttc', stops, l => said.push(l));
    expect(features).toHaveLength(Object.keys(stops).length - 1);
    expect(JSON.stringify(features)).not.toContain('null,null');
    expect(said).toEqual([expect.stringContaining('ttc: 1 stop(s) with no location left off the map: 1759')]);
  });

  it('is not placed at a parent that sits at 0,0', () => {
    const stop = (stop_id: string, stop_lat: string, stop_lon: string, parent_station = '') => ({ stop_id, stop_name: stop_id, stop_lat, stop_lon, parent_station });
    const feed = { stops: [stop('zero', '0', '0'), stop('real', '43', '-79'), stop('a', '', '', 'zero'), stop('b', '', '', 'real')], stopTimes: [{ stop_id: 'a' }, { stop_id: 'b' }] } as never;
    const { gtfs, placed } = placeStopsAtParent(feed);
    expect(placed).toEqual(['b']);
    expect((gtfs as { stops: Array<{ stop_lat: string }> }).stops.map(s => s.stop_lat)).toEqual(['0', '43', '', '43']);
  });

  it('is left out of the older stops files and the search list too', () => {
    const said: string[] = [];
    const point = (stopId: string, coordinates: unknown) => ({ type: 'Feature', properties: { stopId, routes: ['1', '2'] }, geometry: { type: 'Point', coordinates } });
    const kept = stopTileFeatures('a', { features: [point('1', [-79, 43]), point('2', [null, null]), { ...point('3', []), geometry: null }] }, l => said.push(l));
    expect(kept.map(f => f.properties)).toEqual([{ stopId: '1', routes: '1,2', agencySlug: 'a' }]);
    expect(said[0]).toContain('2 stop(s)');
    expect(stopPlace({ lat: 0, lon: 0 })).toEqual({ lat: 0, lon: 0 });
    const search = JSON.stringify([...buildSearchStops([{ slug: 'a', routes: { features: [] }, stops: { x: { name: 'Nowhere', lat: null, lon: null }, y: { name: 'Somewhere', lat: 43, lon: -79 } } }] as never)]);
    expect(search).toContain('Somewhere');
    expect(search).not.toContain('Nowhere');
  });

  it('is not a place at 0,0 when the agency\'s area is read', () => {
    expect(stopsJsonPoints(JSON.stringify({ x: { name: 'N', lat: null, lon: null }, y: { name: 'S', lat: 43, lon: -79 } }))).toEqual([[43, -79]]);
    const point = (stopId: string, coordinates: unknown) => ({ geometry: { type: 'Point', coordinates }, properties: { stopId } });
    expect(stopPointsOf([point('x', [null, null]), point('y', [-79, 43])] as never)).toEqual([[43, -79]]);
  });

  it('both map builds make their stops this way', () => {
    for (const f of ['build-pmtiles.ts', 'build-pmtiles-incremental.ts']) {
      const source = readFileSync(resolve(__dirname, '..', f), 'utf8');
      expect(source, f).toContain('...stopTileFeatures(slug, ');
      expect(source, f).not.toMatch(/parseFloat\(s\.l(at|on)\)/);
    }
  });

  it('changes nothing for stops that have one', () => {
    const said: string[] = [];
    expect(stopTileFeatures('a', { s1: { name: 'Main', lat: 43.1, lon: '-79.2' } }, l => said.push(l))).toEqual([
      { type: 'Feature', properties: { stopId: 's1', name: 'Main', agencySlug: 'a' }, geometry: { type: 'Point', coordinates: [-79.2, 43.1] } }]);
    expect(said).toEqual([]);
  });
});
