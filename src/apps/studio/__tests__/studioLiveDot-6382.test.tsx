// CIV-6382 (Ryan: "i literally asked for these both to be brought up to parity"): Studio's "Live" heading carries main Live's own status
// dot (LiveHeaderDot), by the same status rule (liveHeaderStatus), on the page's list and in its search.
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SidebarCardSection } from '../../../components/Interval/cardUi';

const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');

describe("Studio's Live heading has Live's status dot (CIV-6382)", () => {
  it('the section heading draws what comes before its label on the same line', () => {
    const { getByTestId, getByText } = render(<SidebarCardSection label="Live" lead={<span data-testid="dot" />}><div /></SidebarCardSection>);
    expect(getByTestId('dot').parentElement).toBe(getByText('Live').parentElement);
  });
  it("one dot and one status rule for both pages", () => {
    const running = read('studio/StudioRunningRoutes.tsx');
    expect(running).toMatch(/<LiveHeaderDot[\s\S]*headerStatus=\{liveHeaderStatus\(live\.status\.liveStatusFeeds\)\}/);
    expect(running).toContain('lead={dot}');
    expect(read('studio/StudioSearch.tsx')).toContain('lead={dot}');
    const live = read('studio/Live.tsx');
    expect(live).toContain('const liveDot = <StudioLiveDot live={live} running={listed} />');
    expect(live).toContain('dot={liveDot} only={only}');
    expect(live).toContain('gaps={routeListGaps} dot={liveDot}');
    expect(read('live/liveVehicles/useLiveRouteList.ts')).toContain('useMemo(() => liveHeaderStatus(statusFeeds), [statusFeeds])');
  });
});
