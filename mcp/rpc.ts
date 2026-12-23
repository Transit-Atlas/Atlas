/**
 * The MCP protocol answers both servers give (CIV-1864): the local stdio server (atlas-mcp.ts) and the hosted Worker
 * (workers/atlas-mcp) build initialize, tools/list and tools/call results here, so they can't drift apart. Each server
 * keeps only its own transport, and the hosted one its limits and call log.
 */

/** The MCP protocol versions the servers answer to, newest first; a client asking for another gets the newest. */
// CIV-5541 (CIV-5519): a description, so an app that shows one (ChatGPT's + menu) doesn't show the name twice.
import { SERVER_DESCRIPTION } from './toolUseWhen';
import { MCP_SERVER_TITLE } from '../shared/pageNames';
import { isInputError } from '../shared/mcpInputError';

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

export const SERVER_NAME = 'atlas-studio';
export const SERVER_TITLE = MCP_SERVER_TITLE;

/** The answer to initialize, for the version the client asked for. */
export function initializeResult(requested: string | undefined, version: string, instructions: string) {
  const protocolVersion = (PROTOCOL_VERSIONS as readonly string[]).includes(requested ?? '') ? requested! : PROTOCOL_VERSIONS[0];
  return { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: SERVER_NAME, title: SERVER_TITLE, version, description: SERVER_DESCRIPTION }, instructions };
}

/**
 * CIV-6683: JSON with no indents, but a new line for each of the answer's own fields and each row of a list. Two
 * models each misread a few rows when 24 long answers came as one line; with a row per line they read as well as before.
 */
function answerJson(value: unknown, top = false): string | undefined {
  if (Array.isArray(value)) {
    if (!value.some(x => x !== null && typeof x === 'object')) return JSON.stringify(value);
    return `[\n${value.map(x => answerJson(x) ?? 'null').join(',\n')}\n]`;
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const fields = Object.entries(value).flatMap(([key, x]) => { const text = answerJson(x); return text === undefined ? [] : [`${JSON.stringify(key)}:${text}`]; });
  return `{${fields.join(top ? ',\n' : ',')}}`;
}

/** A tool's answer as MCP text content. */
export function toolText(value: unknown): string {
  return answerJson(value, true) ?? 'null';
}

/** badInput: an error that answers the call's input (McpInputError), logged apart from failures (CIV-5198). */
export interface ToolCallOutcome { ok: boolean; text: string; badInput?: boolean }

/** Runs a tool and gives its text, or its error's message as the text (an error the assistant can tell the person). */
export async function runTool(handler: (args: Record<string, unknown>) => unknown | Promise<unknown>, args: Record<string, unknown>): Promise<ToolCallOutcome> {
  try {
    return { ok: true, text: toolText(await handler(args)) };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e), ...(isInputError(e) ? { badInput: true } : {}) };
  }
}

/** The tools/call result for an outcome. */
export function toolCallResult(o: ToolCallOutcome) {
  return { content: [{ type: 'text', text: o.text }], ...(o.ok ? {} : { isError: true }) };
}
