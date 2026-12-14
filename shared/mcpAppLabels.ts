/**
 * CIV-5527 (Ryan picked 1: every app label reads "App · Platform"): the one place an AI app's name and platform are
 * written, for every MCP page table, the setup page's headings and Studio's Tested-with card. Supersedes CIV-5501's
 * "Claude Web" and "Claude API". Never type an app label anywhere else (guard: mcpAppLabels-5527.test.ts).
 */
export const MCP_APP_LABEL_SEPARATOR = ' · ';

/** The apps and platforms Atlas names. */
export const MCP_APPS = { claude: 'Claude', claudeCode: 'Claude Code', codex: 'Codex', gemini: 'Gemini', chatgpt: 'ChatGPT', cursor: 'Cursor' } as const;
export const MCP_PLATFORMS = { web: 'Web', api: 'API', cli: 'CLI', editor: 'Editor' } as const;
export type McpAppName = typeof MCP_APPS[keyof typeof MCP_APPS];
export type McpPlatformName = typeof MCP_PLATFORMS[keyof typeof MCP_PLATFORMS];

/** "Claude · Web". */
export const appPlatformLabel = (app: McpAppName, platform: McpPlatformName): string => `${app}${MCP_APP_LABEL_SEPARATOR}${platform}`;

/** Every app label Atlas shows, by key, for pages that name a fixed set (the setup page's headings). */
export const MCP_APP_LABELS = {
  claudeWeb: appPlatformLabel(MCP_APPS.claude, MCP_PLATFORMS.web),
  claudeApi: appPlatformLabel(MCP_APPS.claude, MCP_PLATFORMS.api),
  claudeCodeCli: appPlatformLabel(MCP_APPS.claudeCode, MCP_PLATFORMS.cli),
  codexCli: appPlatformLabel(MCP_APPS.codex, MCP_PLATFORMS.cli),
  geminiCli: appPlatformLabel(MCP_APPS.gemini, MCP_PLATFORMS.cli),
  geminiWeb: appPlatformLabel(MCP_APPS.gemini, MCP_PLATFORMS.web),
  chatgptWeb: appPlatformLabel(MCP_APPS.chatgpt, MCP_PLATFORMS.web),
  cursorEditor: appPlatformLabel(MCP_APPS.cursor, MCP_PLATFORMS.editor),
  cursorCli: appPlatformLabel(MCP_APPS.cursor, MCP_PLATFORMS.cli),
} as const;
export type McpAppLabelKey = keyof typeof MCP_APP_LABELS;
