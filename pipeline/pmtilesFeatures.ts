// CIV-5044: the GeoJSON shapes build-pmtiles and build-pmtiles-incremental read and write (one declaration for both).
export interface Feature {
  type: string;
  properties: any;
  geometry: any;
}

export interface FeatureCollection {
  type: string;
  features: Feature[];
}
