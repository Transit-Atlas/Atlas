/** CIV-7769: the check the map build makes first (build-pmtiles.ts), for a refresh run that builds no map. Reads two local files. */
import { dataRefreshGuardError, readDataRefreshMarker } from '../../pipeline/dataRefreshMarker.js';

const error = dataRefreshGuardError(readDataRefreshMarker());
if (error) { console.error(`::error::The map build would refuse this refresh: ${error}`); process.exit(1); }
console.log('The agency list is the one the refresh left, so the map build would take it.');
