import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useLiveRouteSeo } from '../useLiveRouteSeo';
import { liveReportRouteLabel } from '../../lib/liveReportData';

// CIV-6166: the tab title reads the route as the heading does, from the one label (liveReportRouteLabel): YRT's tab said
// "purple A VIVA PURPLE A" and Burlington's "2 Brant" while their headings read "Viva Purple A" and "2 — Brant".
const ready = (routeTitle: string, routeName: { shortName: string; longName: string | null }) =>
  ({ kind: 'done', data: { status: 'ready', routeTitle, routeName } }) as never;

describe("a Live report's tab title (CIV-6166)", () => {
  it('names the route as the heading does', () => {
    renderHook(() => useLiveRouteSeo('yrt', '60301', 'YRT', ready('purple A VIVA PURPLE A', { shortName: 'purple A', longName: 'VIVA PURPLE A' })));
    expect(document.title).toContain(liveReportRouteLabel({ routeTitle: 'purple A VIVA PURPLE A', routeName: { shortName: 'purple A', longName: 'VIVA PURPLE A' } }, '60301')!.text);
    expect(document.title).not.toContain('purple A VIVA');
    renderHook(() => useLiveRouteSeo('burlington', '372', 'Burlington Transit', ready('2 Brant', { shortName: '2', longName: 'Brant' })));
    expect(document.title).toContain('2 — Brant');
  });

  it('heading and tab both read liveReportRouteLabel, and nothing else labels the title (guard)', () => {
    const src = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');
    expect(src('apps/live/routeReport.tsx')).toMatch(/liveReportRouteLabel\(data, route\)/);
    expect(src('hooks/useLiveRouteSeo.ts')).toMatch(/liveReportRouteLabel\(state\.data, route\)/);
    for (const p of ['apps/live/routeReport.tsx', 'hooks/useLiveRouteSeo.ts']) expect(src(p)).not.toMatch(/liveRouteTitleLabel\(|data\.routeTitle\b/);
  });
});
