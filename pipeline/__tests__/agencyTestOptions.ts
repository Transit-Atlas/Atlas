import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ProcessOptions } from '../process-core';

/**
 * A fixture's process options with the agency's own CIV-4022 setting read from its config (config/agencies/<slug>.json),
 * so a fixture test runs as that agency's build does without retyping which agencies have it.
 */
export function agencyTestOptions(slug: string): ProcessOptions {
  const file = resolve(__dirname, '../../config/agencies', `${slug}.json`);
  const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as { lastOpenStopNames?: boolean } : {};
  return { slug, lastOpenStopNames: config.lastOpenStopNames };
}
