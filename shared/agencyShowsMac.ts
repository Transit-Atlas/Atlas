/**
 * CIV-4187: the local API and the local dev MCP import this first, so the settings read "mac" (the Mac's own build shows
 * what "mac" says) before any shared list is built. Never imported by the pipeline, the Workers or the hosted MCP.
 */
import { setShowsWhere } from './agencyShows.js';

setShowsWhere('mac');
