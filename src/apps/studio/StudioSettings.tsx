type Setter = (v: boolean | ((prev: boolean) => boolean)) => void;
/** App's general settings, the ones the main map's Settings menu shows (CIV-2006): the shared gear reads the same
 * values through the map's own props, so Studio needs no copy of its own. */
export interface StudioGeneralSettings {
  lightMode: boolean; setLightMode: Setter;
  showMapLegend: boolean; setShowMapLegend: Setter;
  dataSaver: boolean; setDataSaver: Setter;
}
