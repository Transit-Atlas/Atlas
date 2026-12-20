import { describe, expect, it } from 'vitest';
import { featuresForEnv } from '../../scripts/featureFlags';
import { FEATURE_ROUTES } from '../../shared/config';
import { historyV2Enabled } from '../historyV2Flag';

/**
 * Rules audit move 10: what each build switches on, pinned per mode, so moving the switches into shared/rules/flags.ts
 * is proven to change nothing. Runs shared/config.ts with each env as Vite would (scripts/featureFlags.ts).
 */
const ROOT = new URL('../..', import.meta.url).pathname;
const ALL = ['aiAssistant', 'beta', 'branchReadings', 'cardClickToFlag', 'collapseModeTabs', 'connectionsBar', 'contextLayer', 'corridors', 'dataSourceLink', 'falloffStory', 'frequentService', 'history', 'historyDayPicker', 'internal', 'live', 'liveReports', 'locateCount', 'mapContext', 'matchPercentage', 'nearbyRoutes', 'onDemand', 'outdatedFilter', 'partPeriodLines', 'plannersLink', 'preview', 'researchApps', 'researchersLink', 'routeVariants', 'runningTimes', 'segmentColours', 'shareUtm', 'slowConnectionPrompt', 'sparklineExpand', 'studio', 'trunkFilter', 'unevenBanner', 'whatsNewBetaItems'];
const CASES: Record<string, { env: Record<string, string | boolean>; mode: string; on: string[] }> = {
    public: { env: { VITE_ATLAS_MODE: 'public' }, mode: 'public', on: ['branchReadings', 'collapseModeTabs', 'corridors', 'locateCount', 'partPeriodLines'] },
    preview: { env: { VITE_ATLAS_MODE: 'preview' }, mode: 'preview', on: ['beta', 'branchReadings', 'collapseModeTabs', 'corridors', 'locateCount', 'mapContext', 'matchPercentage', 'onDemand', 'outdatedFilter', 'partPeriodLines', 'preview', 'routeVariants', 'runningTimes', 'slowConnectionPrompt', 'sparklineExpand', 'whatsNewBetaItems'] },
    beta: { env: { VITE_ATLAS_MODE: 'beta', VITE_HISTORY_ENABLED: 'true', VITE_LIVE_REPORTS_ENABLED: 'true' }, mode: 'beta', on: ['beta', 'branchReadings', 'collapseModeTabs', 'corridors', 'history', 'historyDayPicker', 'liveReports', 'locateCount', 'mapContext', 'matchPercentage', 'onDemand', 'outdatedFilter', 'partPeriodLines', 'routeVariants', 'runningTimes', 'segmentColours', 'shareUtm', 'slowConnectionPrompt', 'sparklineExpand', 'trunkFilter', 'whatsNewBetaItems'] },
    dev: { env: { VITE_ATLAS_MODE: 'dev', DEV: true, VITE_LIVE_ENABLED: 'true', VITE_HISTORY_ENABLED: 'true', VITE_HISTORY_DAY_PICKER_ENABLED: 'true', VITE_CARD_CLICK_TO_FLAG_ENABLED: 'true', VITE_UNEVEN_BANNER_ENABLED: 'true' }, mode: 'dev', on: ['aiAssistant', 'beta', 'branchReadings', 'cardClickToFlag', 'collapseModeTabs', 'connectionsBar', 'contextLayer', 'corridors', 'falloffStory', 'frequentService', 'history', 'historyDayPicker', 'internal', 'live', 'liveReports', 'locateCount', 'mapContext', 'matchPercentage', 'nearbyRoutes', 'onDemand', 'outdatedFilter', 'partPeriodLines', 'plannersLink', 'researchApps', 'researchersLink', 'routeVariants', 'runningTimes', 'segmentColours', 'shareUtm', 'slowConnectionPrompt', 'sparklineExpand', 'studio', 'trunkFilter', 'unevenBanner', 'whatsNewBetaItems'] },
    legacyBeta: { env: { VITE_BETA_BUILD: 'true' }, mode: 'beta', on: ['beta', 'branchReadings', 'collapseModeTabs', 'corridors', 'locateCount', 'mapContext', 'matchPercentage', 'onDemand', 'outdatedFilter', 'partPeriodLines', 'routeVariants', 'runningTimes', 'segmentColours', 'shareUtm', 'slowConnectionPrompt', 'sparklineExpand', 'trunkFilter', 'whatsNewBetaItems'] },
    legacyPreview: { env: { VITE_PREVIEW_BUILD: 'true' }, mode: 'preview', on: ['beta', 'branchReadings', 'collapseModeTabs', 'corridors', 'locateCount', 'mapContext', 'matchPercentage', 'onDemand', 'outdatedFilter', 'partPeriodLines', 'preview', 'routeVariants', 'runningTimes', 'slowConnectionPrompt', 'sparklineExpand', 'whatsNewBetaItems'] },
    none: { env: {}, mode: 'public', on: ['branchReadings', 'collapseModeTabs', 'corridors', 'locateCount', 'partPeriodLines'] },
};

describe('feature switches per build (rules audit move 10)', () => {
  for (const [name, c] of Object.entries(CASES)) it(`keeps the ${name} build's mode and switches`, async () => {
    const { mode, features } = await featuresForEnv(c.env, ROOT);
    expect(mode).toBe(c.mode);
    expect(Object.keys(features).sort()).toEqual(ALL);
    expect(Object.entries(features).filter(([, v]) => v).map(([k]) => k).sort()).toEqual(c.on);
  });

  it('keeps the feature routes', () => {
    expect(FEATURE_ROUTES).toEqual({
      research: '/research', studio: '/studio', studioVehicles: '/studio/vehicles', studioChanges: '/studio/changes', studioCoverage: '/studio/features', studioAi: '/studio/ai', liveProduct: '/products/live', studioProduct: '/products/studio', mcpProduct: '/products/mcp', internal: '/internal', mcpDocs: '/internal/mcp', mcpSetup: '/internal/mcp/setup', mcpGenerate: '/internal/mcp/generate', mcpUsers: '/internal/mcp/users', mcpAnalytics: '/internal/mcp/analytics', mcpQuestions: '/internal/mcp/questions', mcpTesting: '/internal/mcp/testing', mcpAnalyticsCombined: '/internal/mcp/analytics/combined', mcpTools: '/internal/mcp/tools', analytics: '/internal/analytics', internalResearch: '/internal/research', buildStats: '/internal/build-stats',
      nightService: '/research/night', freeChildFares: '/research/free-child-fares', bustangConnections: '/research/bustang-connections', falloffStory: '/research/weekday-to-sunday',
      frequentService: { map: '/research/frequent-service', story: '/research/frequent-service/story' },
    });
  });

  it('turns History v2 on only for exactly "1"', () => {
    expect(['1', '0', 'true', '', undefined].map(historyV2Enabled)).toEqual([true, false, false, false, false]);
  });
});
