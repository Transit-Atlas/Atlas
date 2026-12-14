/**
 * CIV-5525 (Atlas-Internal#1716): Gemini web showed field names ("waitMinutes: 10") because answers carried them in text a
 * model repeats. Every text an answer returns under a key that isn't a note (…Note, note, the AI's own instructions) holds
 * no camelCase word, read across every pinned answer of the MCP gate.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const PINS = join(import.meta.dirname, 'gate/pins');
/** Keys whose text is for the AI by design (how to read the answer), as their names say. */
const forTheAi = (key: string) => /note$/i.test(key) || /^(rule|columns|partsColumns|howToRead)$/.test(key);
const CAMEL = /\b[a-z]+[A-Z][A-Za-z]*\b/g;

function leaks(o: unknown, key = '', out: string[] = []): string[] {
  if (Array.isArray(o)) o.forEach(v => leaks(v, key, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) leaks(v, k, out);
  else if (typeof o === 'string' && !forTheAi(key)) for (const w of o.match(CAMEL) ?? []) out.push(`${key}: ${w}`);
  return out;
}

describe('answer text a model repeats holds no field names (CIV-5525)', () => {
  it('no pinned answer carries a camelCase word outside its notes', () => {
    const found: string[] = [];
    for (const f of readdirSync(PINS).filter(n => n.endsWith('.txt'))) {
      const text = readFileSync(join(PINS, f), 'utf8'), at = text.indexOf('{');
      if (at < 0) continue;
      let body: unknown;
      try { body = JSON.parse(text.slice(at)); } catch { continue; }
      found.push(...leaks(body).map(l => `${f} ${l}`));
    }
    expect([...new Set(found)]).toEqual([]);
  });
});
