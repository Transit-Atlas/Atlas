/**
 * CIV-6683: an MCP answer with one field per line, for people: the MCP gate's pins (so `git diff` shows the line that moved)
 * and the answers the internal MCP page opens. The tools send the same JSON with no indents (mcp/rpc.ts toolText). Text that
 * isn't JSON (an error's message, an answer cut in the log) stays as it is.
 */
export function mcpAnswerLines(text: string): string {
  try { return JSON.stringify(JSON.parse(text), null, 1); } catch { return text; }
}
