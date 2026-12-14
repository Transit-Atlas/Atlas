import { liveCloudFetch } from '../../../../lib/liveCloudFetch';
import { recentSegmentData, type SegmentDelayData } from '../../../../utils/segmentDelayView';
import { routeFilesHook } from './routeFilesHook';

/**
 * CIV-1828: every listed route's stop-pair figures (the time-loss report's input), for Studio's "Falls behind" views. One
 * fetch per route, kept for the page's life (the files change only when the analysis is rebuilt): the last
 * LIVE_WINDOW_DAYS service dates, good days only ("Rolling 7 days only"), where the file has them. Only while `enabled`;
 * routes without a file are left out, and the map stays without colours until they arrive (CIV-5576).
 */
export const useTimeLossData = routeFilesHook<SegmentDelayData>((agency, route) => liveCloudFetch('segments', { agency, route, fields: 'segments' })
  .then(r => (r.ok ? r.json() as Promise<{ noData?: boolean; segments?: unknown }> : null))
  .then(j => (j && !j.noData && Array.isArray(j.segments) ? recentSegmentData(j as SegmentDelayData) : null)));
