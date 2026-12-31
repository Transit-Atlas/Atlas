/**
 * CIV-5732: one-time setup of the private Live bucket's read-only key file (local-api/liveReadKeysFile.ts, by default
 * ~/.config/atlas-live-read/keys.env). Copies ONLY the MCP_COVERAGE_ENV_KEYS that are set in the main checkout's
 * .env.local into it, with the folder at 700 and the file at 600, so the local Live readers never open .env.local (which
 * also holds the R2 write keys). Prints key names only, never a value. Refuses to replace a differing file unless --force.
 *
 *   npx tsx scripts/ops/setup-live-read-keys.ts [--force]
 */
import '../../shared/count-reads.mjs';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MCP_COVERAGE_ENV_KEYS, mainCheckoutDotenv } from '../../local-api/mcp-coverage.js';
import { liveReadKeysFile } from '../../local-api/liveReadKeysFile.js';

const force = process.argv.includes('--force');
const source = mainCheckoutDotenv();
const names = MCP_COVERAGE_ENV_KEYS.filter(k => source[k]);
if (!names.length) {
  console.error('None of the read-only key names is set in the main checkout\'s .env.local; nothing written.');
  process.exit(1);
}
// Single quotes keep each value literal in dotenv; a value that can't be quoted that way is refused, not mangled.
const bad = names.filter(k => /['\n\r]/.test(source[k]));
if (bad.length) {
  console.error(`Can't write these as single-quoted dotenv values: ${bad.join(', ')}`);
  process.exit(1);
}
const body = `# CIV-5732: the private Live bucket's read-only keys only (scripts/ops/setup-live-read-keys.ts). Never add write keys.\n${names.map(k => `${k}='${source[k]}'`).join('\n')}\n`;

const file = liveReadKeysFile();
if (existsSync(file) && readFileSync(file, 'utf8') !== body && !force) {
  console.error(`${file} already exists and differs; rerun with --force to replace it.`);
  process.exit(1);
}
mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
chmodSync(dirname(file), 0o700);
writeFileSync(file, body, { mode: 0o600 });
chmodSync(file, 0o600);
console.log(`Wrote ${file} (folder 700, file 600): ${names.join(', ')}`);
