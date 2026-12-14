import { buildIdFromEnv } from '../shared/buildId.js';
import { jsonResponse, type ApiResponse } from '../shared/http.js';

export default function handler(_req: unknown, res: ApiResponse): void {
  const buildId = buildIdFromEnv(process.env) ?? null;
  jsonResponse(res, { buildId }, 200, { 'Cache-Control': 'no-store, max-age=0' });
}
