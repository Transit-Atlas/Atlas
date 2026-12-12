import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { setSourceData } from '../setSourceData';

const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const line: GeoJSON.Feature = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } };
const source = () => ({ setData: vi.fn() }) as unknown as maplibregl.GeoJSONSource & { setData: ReturnType<typeof vi.fn> };

describe('setSourceData (CIV-4993)', () => {
  it('skips empty data on a source that is still empty, so MapLibre does not re-read its tiles', () => {
    const s = source();
    setSourceData(s, fc([]));
    setSourceData(s, fc([]));
    expect(s.setData).not.toHaveBeenCalled();
  });

  it('sends new features, skips the same list again, and sends the clear back to empty', () => {
    const s = source();
    const features = [line];
    setSourceData(s, fc(features));
    setSourceData(s, fc(features));
    expect(s.setData).toHaveBeenCalledTimes(1);
    setSourceData(s, fc([line]));
    expect(s.setData).toHaveBeenCalledTimes(2);
    setSourceData(s, fc([]));
    expect(s.setData).toHaveBeenCalledTimes(3);
    expect(s.setData.mock.calls[2][0].features).toEqual([]);
    setSourceData(s, fc([]));
    expect(s.setData).toHaveBeenCalledTimes(3);
  });
});
