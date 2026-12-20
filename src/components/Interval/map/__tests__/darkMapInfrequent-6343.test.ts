import { readFileSync } from 'node:fs';
import { keyCandidates } from '../../../../utils/mapExportDetails';
import { historyYearRoutes } from '../../../../../shared/historyYearMap';
import { describe, expect, it } from 'vitest';
import { DARK_MAP_INFREQUENT, TIER_COLOURS, COLOR_VISION_TIER_COLOURS } from '../../../../../shared/rules/colours';
import { getHeadwayTiers, localRouteHeadwayColor } from '../../../../../shared/colors';
import { buildEffectiveHeadwayColorExpression } from '../routeStyle';

// CIV-6343 (Ryan, 2026-12-19, picked 1: "1 and next"): on the dark map only, Infrequent is a lighter grey, so it no longer reads
// as a street. The mocked values he picked from; the light map and the cards keep today's grey.
describe('the dark map\'s lighter Infrequent (CIV-6343)', () => {
  it('holds the picked greys, both palettes', () => {
    expect(DARK_MAP_INFREQUENT).toEqual({ default: '#838b98', friendly: '#8a8a8a' });
  });
  it('the dark map takes them; the light map and the cards keep the palettes\' own grey', () => {
    for (const mode of ['default', 'friendly'] as const) {
      const own = (mode === 'default' ? TIER_COLOURS : COLOR_VISION_TIER_COLOURS).at(-1);
      expect(getHeadwayTiers(mode, true).at(-1)!.color).toBe(DARK_MAP_INFREQUENT[mode]);
      expect(getHeadwayTiers(mode).at(-1)!.color).toBe(own);
      expect(getHeadwayTiers(mode, true).slice(0, -1)).toEqual(getHeadwayTiers(mode).slice(0, -1));
      expect(localRouteHeadwayColor(null, mode, true)).toBe(DARK_MAP_INFREQUENT[mode]);
      expect(localRouteHeadwayColor(null, mode)).toBe(own);
      const dark = JSON.stringify(buildEffectiveHeadwayColorExpression('midday', mode, true));
      expect(dark).toContain(DARK_MAP_INFREQUENT[mode]);
      expect(dark).not.toContain(own!);
      expect(JSON.stringify(buildEffectiveHeadwayColorExpression('midday', mode))).toContain(own!);
    }
  });
  it('the map lines and the key ask for the dark map\'s palette in dark mode', () => {
    const read = (p: string) => readFileSync(p, 'utf8');
    const styling = read('src/components/Interval/map/useRouteStyling.ts');
    expect(styling).toContain('applyLiveContextPaint(map, period, colorMode, !lightMode,');
    expect(styling).toMatch(/buildLineColorExpr\([^)]*, !lightMode\)/);
    expect(read('src/components/Interval/map/useRouteTileStatus.ts')).toContain('localRouteHeadwayColor(periodHeadway, colorMode, !lightMode)');
    expect(read('src/components/Interval/PersistentMapLegend.tsx')).toContain('useHeadwayTiers({ darkMap: !lightMode })');
    // The export's key and History's year lines follow the same map (Manager's ask-check, 2026-12-20).
    expect(read('src/components/Interval/map/useMapExport.ts')).toContain('darkMap: !state.lightMode,');
    expect(read('src/apps/History.tsx').match(/darkMap: !lightMode/g)).toHaveLength(2);
    expect(read('src/App.tsx')).toContain('<History active={inHistory} lightMode={lightMode}');
  });
  it('a dark map export\'s key and History\'s year lines use the dark map\'s Infrequent grey', () => {
    for (const mode of ['default', 'friendly'] as const) {
      const key = (darkMap: boolean) => keyCandidates({ view: 'frequency', colorMode: mode, darkMap, frequentServiceFrequency: 15, nightServiceFrequency: 60 } as never).map(k => k.color);
      expect(key(true).at(-1)).toBe(DARK_MAP_INFREQUENT[mode]);
      expect(key(false).at(-1)).toBe(getHeadwayTiers(mode).at(-1)!.color);
      const agency = { routes: [{ routeShortName: '9', snapshots: [{ year: 2020, headways: {} }] }], coverageYears: [2020] };
      const line = (darkMap: boolean) => historyYearRoutes(agency as never, 2020, mode, undefined, null, undefined, darkMap)[0]?.color;
      expect(line(true)).toBe(DARK_MAP_INFREQUENT[mode]);
      expect(line(false)).toBe(getHeadwayTiers(mode).at(-1)!.color);
    }
  });
});
