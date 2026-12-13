import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expectOnlyShrinks } from '../shared/__tests__/onlyShrinks';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-4524: the MCP tools' answer notes (note, ...Note and howToRead fields) live in mcp/answerNotes.ts. A note typed
// inline in mcp as a string or template literal counts here, per file; the count can only shrink, so a new note
// goes in the module.
const root = join(__dirname, '..');
const MCP_DIR = join(root, 'mcp');
const INLINE_NOTE = /\b(?:note|[A-Za-z]+Note|howToRead)\s*:\s*['"`]/g;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (name !== 'answerNotes.ts' && /\.ts$/.test(name) && !/\.test\.ts$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

const inlineNotes = (text: string) => text.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n').match(INLINE_NOTE)?.length ?? 0;

describe('MCP answer notes guard (CIV-4524)', () => {
  const files = sources(MCP_DIR).map(p => ({ rel: relative(root, p), text: readFileSync(p, 'utf8') }));

  it('reads the MCP tool files', () => {
    expect(files.some(f => f.rel === 'mcp/tools.ts')).toBe(true);
  });

  it('catches a note typed inline, and not one read from the module', () => {
    expect(inlineNotes("      note: 'Atlas has not built a schedule comparison for this agency.' };")).toBe(1);
    expect(inlineNotes('      howToRead: "before and after are Atlas\'s frequency grades",')).toBe(1);
    expect(inlineNotes('nowDayNote: `It\'s ${now.day} there now.` }')).toBe(1);
    expect(inlineNotes('      howToRead: MCP_ANSWER_NOTES.changesHowToRead,')).toBe(0);
    expect(inlineNotes('    // note: a comment')).toBe(0);
  });

  it('inline answer notes in mcp only shrink', () => {
    const found = Object.fromEntries(files.map(f => [f.rel, inlineNotes(f.text)]));
    expectOnlyShrinks('mcpInlineNotes', found, { about: 'CIV-4524: answer notes (note, ...Note, howToRead) typed inline in mcp, per file. Moving one into mcp/answerNotes.ts lowers its count; a new inline note fails.' });
  });

  it('tools.ts reads its notes from the module', () => {
    const tools = files.find(f => f.rel === 'mcp/tools.ts')!.text;
    expect(tools).toMatch(/import \{ MCP_ANSWER_NOTES \} from '.\/answerNotes'/);
    expect(MCP_ANSWER_NOTES.busesHowToRead('buses')).toContain('say the total is your sum, not an Atlas figure.');
  });
});
