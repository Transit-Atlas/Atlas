/**
 * Two checks on every call's arguments, against the tool's own schema, for both servers (serverTools.ts):
 * - Transit-Atlas/Atlas-Internal#1670 (CIV-5359): an agency left out or sent empty ("") says it is missing, instead of
 *   being read as a name ('"" matches several agencies').
 * - Transit-Atlas/Atlas-Internal#1634: an argument the tool doesn't take (route_frequency's period: "now") is named in the
 *   answer as ignored, so an answer is never read as if it used it.
 */
import { inputError } from '../shared/mcpInputError';
import { MCP_ANSWER_NOTES } from './answerNotes';
import type { Args } from './toolHelpers';

type Schema = { properties?: Record<string, unknown>; required?: readonly string[] };
type Tool = { name: string; inputSchema?: Schema };

/** The arguments a call sent that the tool's schema doesn't have, in the order sent. */
export function unknownArguments(schema: Schema | undefined, args: Args): string[] {
  const props = schema?.properties ?? {};
  return Object.keys(args).filter(k => !(k in props));
}

/** Whether an agency argument holds a name: present and not blank. */
const blank = (v: unknown): boolean => v == null || (typeof v === 'string' && v.trim() === '');

export function withArgumentChecks<T extends Record<string, (args: Args) => unknown | Promise<unknown>>>(handlers: T, tools: readonly Tool[]): T {
  const schemas = new Map(tools.map(t => [t.name, t.inputSchema]));
  return Object.fromEntries(Object.entries(handlers).map(([name, h]) => [name, async (args: Args) => {
    const schema = schemas.get(name);
    let given = args ?? {};
    if (schema?.properties && 'agency' in schema.properties && blank(given.agency)) {
      if (schema.required?.includes('agency')) throw inputError(MCP_ANSWER_NOTES.giveAgency);
      const { agency: _, ...rest } = given; given = rest;
    }
    const out = await h(given);
    const ignored = schema ? unknownArguments(schema, given) : [];
    if (!ignored.length || !out || typeof out !== 'object' || Array.isArray(out)) return out;
    return { ...out, ignoredArguments: ignored, ignoredArgumentsNote: MCP_ANSWER_NOTES.ignoredArguments(ignored) };
  }])) as T;
}
