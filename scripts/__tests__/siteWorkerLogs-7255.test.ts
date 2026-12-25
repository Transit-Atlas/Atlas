import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

// CIV-7255: an entry per request would keep a visitor's IP address, rough location and the map position in the address they opened.
const FOLDER = new URL('../../workers/atlas-site-test/', import.meta.url);
const configs = readdirSync(FOLDER).filter(f => /^wrangler.*\.jsonc$/.test(f));

describe("the site Workers' stored logs", () => {
  it('covers the test copy, beta and the live copy', () => {
    expect(configs).toEqual(expect.arrayContaining(['wrangler.jsonc', 'wrangler.beta.jsonc', 'wrangler.live.jsonc']));
  });

  it.each(configs)('%s keeps no entry per request, and no query in an address', file => {
    const { config, error } = ts.parseConfigFileTextToJson(file, readFileSync(new URL(file, FOLDER), 'utf8'));
    expect(error).toBeUndefined();
    const { observability } = config;
    expect(observability.logs.invocation_logs).toBe(false);
    expect(observability.redact_query_string).toBe(true);
    // Traces would keep addresses of their own.
    expect(observability.traces?.enabled ?? false).toBe(false);
  });
});
