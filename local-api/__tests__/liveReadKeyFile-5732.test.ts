// CIV-5732: the private Live bucket's readers take their read-only keys from their own owner-only key file, never from an
// .env.local (which also holds the R2 write keys). The file is pointed at a temp copy here; the cloud has no ~/.config.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MCP_COVERAGE_ENV_KEYS, mainCheckoutEnv } from '../mcp-coverage';
import { LIVE_READ_KEYS_FILE_ENV } from '../liveReadKeysFile';

const saved = process.env[LIVE_READ_KEYS_FILE_ENV];
let dir: string | null = null;
afterEach(() => {
  if (saved === undefined) delete process.env[LIVE_READ_KEYS_FILE_ENV]; else process.env[LIVE_READ_KEYS_FILE_ENV] = saved;
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

function useFile(body: string | null): void {
  dir = mkdtempSync(join(tmpdir(), 'live-read-keys-'));
  const file = join(dir, 'keys.env');
  if (body !== null) writeFileSync(file, body);
  process.env[LIVE_READ_KEYS_FILE_ENV] = file;
}

describe('the read-only key file (CIV-5732)', () => {
  it('returns only the allowed names, never a write key placed in the file', () => {
    useFile([...MCP_COVERAGE_ENV_KEYS.map(k => `${k}=test-${k}`), 'R2_ACCESS_KEY_ID=write-id', 'R2_SECRET_ACCESS_KEY=write-secret', 'OTHER=x'].join('\n'));
    const env = mainCheckoutEnv();
    expect(Object.keys(env).sort()).toEqual([...MCP_COVERAGE_ENV_KEYS].sort());
    expect(env).not.toHaveProperty('R2_ACCESS_KEY_ID');
    expect(env).not.toHaveProperty('R2_SECRET_ACCESS_KEY');
    expect(env.MCP_LIVE_BUCKET).toBe('test-MCP_LIVE_BUCKET');
  });

  it('returns {} when the file is missing', () => {
    useFile(null);
    expect(mainCheckoutEnv()).toEqual({});
  });

  it('no local-api source reads .env.local except the Live feed keys and the dotenv helper', () => {
    const ALLOWED: Record<string, string> = {
      'local-api/liveFeedKeys.ts': 'the Live feed API keys (CIV-2072), not storage keys',
      'local-api/mcp-coverage.ts': 'mainCheckoutDotenv, used only by liveFeedKeys and the one-time key-file setup',
    };
    const files = readdirSync('local-api').filter(f => f.endsWith('.ts')).map(f => `local-api/${f}`);
    const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(files.filter(f => !(f in ALLOWED) && code(f).includes('.env.local'))).toEqual([]);
    // mainCheckoutEnv itself reads the key file, not the dotenv helper.
    const fn = code('local-api/mcp-coverage.ts').match(/export function mainCheckoutEnv\(\)[\s\S]*?\n}/)?.[0] ?? '';
    expect(fn).toContain('liveReadKeysFile()');
    expect(fn).not.toMatch(/mainCheckoutDotenv|\.env\.local/);
    expect(Object.keys(ALLOWED).filter(f => !files.includes(f))).toEqual([]);
  });
});
