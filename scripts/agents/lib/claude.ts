/**
 * Shared Claude call for Atlas background agents (CIV-4024 bug triage, CIV-4025 review critic).
 *
 * One function, runAgent(): a manual tool loop on the beta Messages API with
 * - optional custom tools (each with its own handler),
 * - optional remote MCP servers (Messages API MCP connector),
 * - optional structured JSON output, or (safer, CIV-4062) an answer tool whose input is the final answer,
 * - hard caps on turns and tokens per turn,
 * and it returns the summed usage plus a dollar cost from PRICES.
 *
 * Logs nothing itself: Atlas is a public repo, so callers print only counts, IDs and cost.
 */
import Anthropic from '@anthropic-ai/sdk';

/** Sonnet 5.5, the model the background agents run on; its prices are in PRICES. */
export const SONNET_MODEL = 'claude-sonnet-5-5';

/** Cache writes bill at this multiple of the input price (5-minute TTL). */
export const CACHE_WRITE_MULTIPLIER = 1.25;

/** $ per million tokens. Cache writes bill at CACHE_WRITE_MULTIPLIER x input. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  [SONNET_MODEL]: { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

/**
 * CIV-4062 backstop for every agent's text fields: markup or JSON pieces mean model output leaked into the answer
 * (CIV-4060's summary held `}}</parameter>Wait, …{`). Plain sentences never need braces, angle-bracket tags or code
 * fences. A field that matches is refused, and nothing is written.
 */
export const LEAKED_MARKUP = /[{}]|<\/?[A-Za-z_][\w:-]*[\s/>]|```/;

export function hasLeakedMarkup(text: string | null | undefined): boolean {
  return LEAKED_MARKUP.test(text ?? '');
}

export interface AgentTool {
  definition: Anthropic.Beta.BetaTool;
  /** Returns the tool result text. Throwing returns an is_error result to Claude. */
  run: (input: unknown) => Promise<string>;
}

export interface McpServer {
  name: string;
  url: string;
  authorizationToken?: string;
}

export interface RunAgentOptions {
  model: keyof typeof PRICES;
  system: string;
  /** The first user message's content blocks (text, images, documents). */
  content: Anthropic.Beta.BetaContentBlockParam[];
  tools?: AgentTool[];
  mcpServers?: McpServer[];
  /** JSON schema for the final answer (structured outputs). */
  outputSchema?: Record<string, unknown>;
  /**
   * CIV-4062: Claude ends by calling this tool, and its input is the answer (`json`). Text Claude writes around tool
   * calls can't mix into it, as it can into a structured-output text answer (CIV-4060 got stray model text in a
   * summary). The tool is strict, so its input matches the schema. Use instead of outputSchema.
   */
  answerTool?: { name: string; description: string; schema: Record<string, unknown> };
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Hard cap on API calls in the loop. */
  maxTurns: number;
  /** Hard cap on output tokens per API call. */
  maxTokensPerTurn: number;
  /** Optional client; tests inject a fake. */
  client?: Anthropic;
}

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface RunAgentResult {
  /** Final text (the JSON string when outputSchema is set). */
  text: string;
  /** The answer tool's input when answerTool is set and Claude called it; else the parsed text when outputSchema is set. */
  json: unknown;
  stopReason: string;
  turns: number;
  /** True when the loop stopped at maxTurns before Claude finished. */
  hitTurnCap: boolean;
  usage: UsageTotals;
  costUsd: number;
  /** Model that served the final turn (differs from the request if a fallback ran). */
  servedBy: string;
}

export function costOf(model: string, u: UsageTotals): number {
  const p = PRICES[model] ?? PRICES['claude-opus-5-5'];
  return (
    (u.inputTokens * p.input +
      u.cacheWriteTokens * p.input * CACHE_WRITE_MULTIPLIER +
      u.cacheReadTokens * p.cacheRead +
      u.outputTokens * p.output) /
    1_000_000
  );
}

export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  const client = opts.client ?? new Anthropic();
  const tools = opts.tools ?? [];
  const mcp = opts.mcpServers ?? [];
  const handlers = new Map(tools.map((t) => [t.definition.name, t.run]));

  if (opts.answerTool && opts.outputSchema) throw new Error('runAgent: answerTool or outputSchema, not both');
  const answerName = opts.answerTool?.name;
  const toolParams: Anthropic.Beta.BetaToolUnion[] = [
    ...tools.map((t) => t.definition),
    ...(opts.answerTool
      ? [{ name: opts.answerTool.name, description: opts.answerTool.description, input_schema: opts.answerTool.schema as Anthropic.Beta.BetaTool.InputSchema, strict: true }]
      : []),
    ...mcp.map((s): Anthropic.Beta.BetaMCPToolset => ({ type: 'mcp_toolset', mcp_server_name: s.name })),
  ];
  const betas: Anthropic.Beta.AnthropicBeta[] = ['server-side-fallback-2026-07-01'];
  if (mcp.length) betas.push('mcp-client-2025-11-20');

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: opts.content }];
  const usage: UsageTotals = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  let costUsd = 0;
  let turns = 0;
  let last: Anthropic.Beta.BetaMessage | undefined;
  let answer: unknown = undefined;

  while (turns < opts.maxTurns) {
    turns += 1;
    const stream = client.beta.messages.stream({
      model: opts.model,
      max_tokens: opts.maxTokensPerTurn,
      system: opts.system,
      messages,
      betas,
      fallbacks: 'default',
      ...(toolParams.length ? { tools: toolParams } : {}),
      ...(mcp.length
        ? {
            mcp_servers: mcp.map((s) => ({
              type: 'url' as const,
              name: s.name,
              url: s.url,
              ...(s.authorizationToken ? { authorization_token: s.authorizationToken } : {}),
            })),
          }
        : {}),
      output_config: {
        effort: opts.effort ?? 'medium',
        ...(opts.outputSchema ? { format: { type: 'json_schema' as const, schema: opts.outputSchema } } : {}),
      },
    });
    last = await stream.finalMessage();

    const turnUsage: UsageTotals = {
      inputTokens: last.usage.input_tokens,
      outputTokens: last.usage.output_tokens,
      cacheReadTokens: last.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: last.usage.cache_creation_input_tokens ?? 0,
    };
    usage.inputTokens += turnUsage.inputTokens;
    usage.outputTokens += turnUsage.outputTokens;
    usage.cacheReadTokens += turnUsage.cacheReadTokens;
    usage.cacheWriteTokens += turnUsage.cacheWriteTokens;
    costUsd += costOf(last.model, turnUsage);

    messages.push({ role: 'assistant', content: last.content });

    const answered = answerName ? last.content.find((b) => b.type === 'tool_use' && b.name === answerName) : undefined;
    if (answered && answered.type === 'tool_use') {
      answer = answered.input;
      break;
    }
    if (last.stop_reason === 'pause_turn') continue;
    if (last.stop_reason !== 'tool_use') break;

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const block of last.content) {
      if (block.type !== 'tool_use') continue;
      const run = handlers.get(block.name);
      try {
        if (!run) throw new Error(`Unknown tool ${block.name}`);
        results.push({ type: 'tool_result', tool_use_id: block.id, content: await run(block.input) });
      } catch (err) {
        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: err instanceof Error ? err.message : String(err),
          is_error: true,
        });
      }
    }
    messages.push({ role: 'user', content: results });
  }

  const text = (last?.content ?? [])
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let json: unknown = answer ?? null;
  if (!opts.answerTool && opts.outputSchema && text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  const stopReason = last?.stop_reason ?? 'none';
  return {
    text,
    json,
    stopReason,
    turns,
    hitTurnCap: answer === undefined && turns >= opts.maxTurns && (stopReason === 'tool_use' || stopReason === 'pause_turn'),
    usage,
    costUsd,
    servedBy: last?.model ?? opts.model,
  };
}
