import { useState } from 'react';
import { MCP_USAGE_DAYS_DEFAULT, type McpUsageDayChoice } from '../../../shared/mcpTesters';

/**
 * CIV-5978: the page's one day choice, shared by the section's tiles (McpOverview, which now shows Questions and Calls
 * once, each with its sparkline) and the tools chart (McpCalls). The choice itself renders at the top of that section
 * in McpOverview; this hook stays here so every MCP page keeps one home for it.
 */
export const useUsageDays = () => useState<McpUsageDayChoice>(MCP_USAGE_DAYS_DEFAULT);
