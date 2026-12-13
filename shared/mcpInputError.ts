/**
 * CIV-5198 (Atlas-Internal#1523): an answer to input the tool can't take (no agency or route of that name, a part of the day
 * it doesn't know, a missing argument). It is still the tool's error to the assistant (isError, so it asks again or says
 * so), but the call log keeps it apart from a failure of the server, so the MCP page's error rates count real errors only.
 * Every tool's input throw is one of these (mcpInputErrorGuard).
 */
export class McpInputError extends Error {
  readonly badInput = true;
}

/** An input error from its message. */
export const inputError = (message: string): McpInputError => new McpInputError(message);

/** Whether an error thrown by a tool is an answer to its input (McpInputError, or one built on it), not a failure. */
export const isInputError = (e: unknown): boolean => e instanceof Error && (e as { badInput?: unknown }).badInput === true;
