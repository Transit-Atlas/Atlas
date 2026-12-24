import { useState, useEffect, useMemo } from 'react';
import { syncUrlParams } from '../../shared/syncUrlParams';
import { APP_URL, currentSearch, readUrlParam, urlParamPresent, urlParamUpdate } from '../../shared/urlSchema';
import { usePersistedFilterPref } from '../hooks/usePersistedFilterPref';

/** The persisted general settings (theme, low-quality filter, legend, data saver) and the bundle Studio and Live read. */
export function useAppSettings() {
  const [lightMode, setLightMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('theme') !== 'dark';
    }
    return true;
  });
  const [hideLowQuality, setHideLowQuality] = useState(() => {
    if (typeof window === 'undefined') return false;
    const fromLink = readUrlParam(currentSearch(), APP_URL.hideLowQuality);
    if (fromLink != null) return fromLink;
    return localStorage.getItem('atlas_pref_hide_low_quality') === 'true';
  });
  const [showMapLegend, setShowMapLegend] = useState(() => (
    typeof window !== 'undefined' && localStorage.getItem('atlas_pref_map_legend') === 'true'
  ));
  const [dataSaver, setDataSaver] = useState(() => (
    (() => {
      if (typeof window === 'undefined') return false;
      return localStorage.getItem('atlas_pref_data_saver') === 'true';
    })()
  ));
  // CIV-2006: the same general settings in Studio's Settings menu, and Live's (CIV-3813).
  const studioSettings = useMemo(() => ({ lightMode, setLightMode, showMapLegend, setShowMapLegend, dataSaver, setDataSaver }), [lightMode, showMapLegend, dataSaver]);

  // CIV-6194: a link's ?quality= lasts for this visit only, as the map's other link filters do (#891); it becomes the saved
  // setting once the viewer changes it.
  const [qualityFromLink] = useState(() => typeof window !== 'undefined' && urlParamPresent(new URLSearchParams(currentSearch()), APP_URL.hideLowQuality));
  usePersistedFilterPref('atlas_pref_hide_low_quality', String(hideLowQuality), qualityFromLink);
  useEffect(() => {
    syncUrlParams(urlParamUpdate(APP_URL.hideLowQuality, hideLowQuality));
  }, [hideLowQuality]);

  useEffect(() => {
    localStorage.setItem('atlas_pref_map_legend', String(showMapLegend));
  }, [showMapLegend]);

  useEffect(() => {
    localStorage.setItem('atlas_pref_data_saver', String(dataSaver));
  }, [dataSaver]);
  return {
    lightMode, setLightMode, hideLowQuality, setHideLowQuality, showMapLegend, setShowMapLegend, dataSaver, setDataSaver, studioSettings,
  };
}
