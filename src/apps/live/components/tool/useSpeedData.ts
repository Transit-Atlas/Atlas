import type { SpeedFile } from '../../../../../shared/liveSpeed';
import { liveCloudFetch } from '../../../../lib/liveCloudFetch';
import { routeFilesHook } from './routeFilesHook';

/**
 * CIV-4074: every listed route's Speed file, for Studio's Speed map. Speed files are Studio's: the public cloud reader
 * answers 404, and a dev build asks the local API (liveCloudFetch). One fetch per route, kept for the page's life (the files
 * change only when Studio's Live run rebuilds them). Only while `enabled`; routes without one are left out (CIV-5576).
 */
export const useSpeedData = routeFilesHook<SpeedFile>((agency, route) => liveCloudFetch('speed', { agency, route })
  .then(r => (r.ok ? r.json() as Promise<{ status: string; file?: SpeedFile }> : null))
  .then(j => (j?.status === 'ready' && j.file && Array.isArray(j.file.stretches) ? j.file : null)));
