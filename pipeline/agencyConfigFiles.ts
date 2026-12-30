import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Every agency's config in a folder (config/agencies), in file-name order; order.json is a list, not an agency. */
export function readAgencyConfigs(dir: string): Array<Record<string, unknown>> {
  return readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'order.json').sort()
    .map(f => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as Record<string, unknown>);
}
