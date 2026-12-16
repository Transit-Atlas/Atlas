/**
 * Local dev API server — proxied by Vite at /api/* → localhost:5001.
 * The Live endpoints live in local-api/, outside api/, so they never deploy as Vercel functions.
 * Run alongside `npm run dev` via `npm run dev:api`
 */
// CIV-4187: this server runs only on the Mac, so the agencies' `shows` settings read "mac" (first import: before any list is built).
import './shared/agencyShowsMac.js';
import { createServer } from 'http';
import { config } from 'dotenv';
import { resolve } from 'path';
config({ path: resolve('.env.local') });
// CIV-2072: the Live feed keys (only those) come from the main checkout's .env.local when this checkout has none.
const { loadLiveFeedKeys } = await import('./local-api/liveFeedKeys.js');
const { devFetchRequest } = await import('./local-api/devRequest.js');
const { isLocalRequest, LOCAL_API_HOST } = await import('./local-api/localOnly.js');
loadLiveFeedKeys();

const API_PORT = Number(process.env.ATLAS_API_PORT ?? 5001);

const handlers: Record<string, (req: Request) => Promise<Response>> = {};

async function loadHandlers() {
  const { default: liveVehicles } = await import('./local-api/live-vehicles.js');
  const { default: cartoTiles } = await import('./local-api/carto-tiles.js');
  const { privacyRegionResponse } = await import('./shared/privacyRegionResponse.js');
  const { default: liveSegments } = await import('./local-api/live-segments.js');
  const { default: liveRecent } = await import('./local-api/live-recent.js');
  const { default: liveTripsToday } = await import('./local-api/live-trips-today.js');
  handlers['/api/live-trips-today'] = liveTripsToday.fetch;
  const { default: liveGapsNow } = await import('./local-api/live-gaps-now.js');
  const { default: liveNetwork } = await import('./local-api/live-network.js');
  const { default: liveDashboard } = await import('./local-api/live-dashboard.js');
  handlers['/api/live-segments'] = liveSegments.fetch;
  handlers['/api/live-recent'] = liveRecent.fetch;
  handlers['/api/live-gaps-now'] = liveGapsNow.fetch;
  handlers['/api/live-network'] = liveNetwork.fetch;
  const { default: liveLateness } = await import('./local-api/live-lateness.js');
  handlers['/api/live-lateness'] = liveLateness.fetch;
  handlers['/api/live-dashboard'] = liveDashboard.fetch;
  const { default: liveAgency } = await import('./local-api/live-agency.js');
  handlers['/api/live-agency'] = liveAgency.fetch;
  const { default: liveStudioAgencies } = await import('./local-api/live-studio-agencies.js');
  handlers['/api/live-studio-agencies'] = liveStudioAgencies.fetch;
  const { default: liveGaps } = await import('./local-api/live-gaps.js');
  handlers['/api/live-gaps'] = liveGaps.fetch;
  // CIV-4074: Studio's Speed map (local only; the public cloud reader never serves Speed files).
  const { default: liveSpeed } = await import('./local-api/live-speed.js');
  handlers['/api/live-speed'] = liveSpeed.fetch;
  handlers['/api/live-vehicles'] = liveVehicles.fetch;
  handlers['/api/carto-tiles'] = cartoTiles.fetch;
  const { default: mcpCoverage } = await import('./local-api/mcp-coverage.js');
  handlers['/api/mcp-coverage'] = mcpCoverage.fetch;
  const { default: mcpTesters } = await import('./local-api/mcp-testers.js');
  handlers['/api/mcp-testers'] = mcpTesters.fetch;
  const { default: analytics } = await import('./local-api/analytics.js');
  handlers['/api/analytics'] = analytics.fetch;
  const { default: routeNow } = await import('./local-api/route-now.js');
  handlers['/api/route-now'] = routeNow.fetch;
  handlers['/api/privacy-region'] = privacyRegionResponse;
}

await loadHandlers();

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${API_PORT}`);
  const pathname = url.pathname;
  const handler = handlers[pathname];

  // CIV-6079: only this Mac's own pages and scripts are answered, and no CORS header is sent: Vite's proxy makes every page same-origin.
  if (!isLocalRequest(new Headers(Object.entries(req.headers).filter((h): h is [string, string] => typeof h[1] === 'string')))) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Refused' }));
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (!handler) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `No handler for ${pathname}` }));
    return;
  }

  try {
    // Headers (CIV-2202: the MCP page's link changes check Origin and their own header) and bodies (CIV-4923) go through.
    const request = await devFetchRequest(req, API_PORT);
    const response = await handler(request);
    const body = Buffer.from(await response.arrayBuffer());
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.writeHead(response.status);
    res.end(body);
  } catch (err) {
    // The detail stays in this server's log; the client gets a fixed message (code scanning alert #55).
    console.error('[api-dev-server]', err);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Internal server error' }));
  }
}).listen(API_PORT, LOCAL_API_HOST, () => {
  console.log(`API dev server listening on http://localhost:${API_PORT}`);
  console.log('Routes: /api/live-vehicles, /api/live-segments, /api/live-dashboard, /api/live-agency, /api/live-studio-agencies, /api/live-gaps, /api/live-recent, /api/live-gaps-now, /api/live-lateness, /api/carto-tiles (dev basemap), /api/privacy-region');
});
