// CIV-5110: reads config/history-backfill-sources.json for the History backfill workflow.
// A period value is a URL string (legacy, no pinned hash) or { url, sha256 }. Keys starting with "_" are notes.
// CLI (used by .github/workflows/history-backfill.yml):
//   node scripts/history/backfillSources.mjs list <slug>   prints "<stem> <url> <sha256|->" per period
//   node scripts/history/backfillSources.mjs slugs         prints the slugs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SHA256 = /^[0-9a-f]{64}$/;
const STEM = /^[0-9]{8}$/;

/** Normalises one agency's entry to [{ stem, url, sha256 }] (sha256 null when unpinned). Throws on a bad shape. */
export function listPeriods(entry, slug = '?') {
  if (!entry || typeof entry !== 'object') throw new Error(`${slug}: no entry in history-backfill-sources.json`);
  const out = [];
  for (const [stem, value] of Object.entries(entry)) {
    if (stem.startsWith('_')) continue;
    if (!STEM.test(stem)) throw new Error(`${slug}: bad period key ${stem}`);
    let url;
    let sha256 = null;
    if (typeof value === 'string') url = value;
    else if (value && typeof value === 'object') {
      url = value.url;
      if (value.sha256 !== undefined) {
        if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) throw new Error(`${slug} ${stem}: sha256 must be 64 lowercase hex characters`);
        sha256 = value.sha256;
      }
    } else throw new Error(`${slug} ${stem}: expected a URL string or { url, sha256 }`);
    if (typeof url !== 'string' || !/^https:\/\/\S+$/.test(url)) throw new Error(`${slug} ${stem}: bad url`);
    out.push({ stem, url, sha256 });
  }
  return out;
}

export function loadSources(path = new URL('../../config/history-backfill-sources.json', import.meta.url)) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, slug] = process.argv.slice(2);
  const sources = loadSources();
  if (cmd === 'slugs') console.log(Object.keys(sources).join('\n'));
  else if (cmd === 'list') for (const p of listPeriods(sources[slug], slug)) console.log(`${p.stem} ${p.url} ${p.sha256 ?? '-'}`);
  else { console.error('usage: backfillSources.mjs list <slug> | slugs'); process.exit(2); }
}
