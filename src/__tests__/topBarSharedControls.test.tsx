import '../test/savedReads';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import Studio from '../apps/studio/Studio';
import { AppHeaderBar } from '../appView/AppHeaderBar';
import { HeaderControls } from '../apps/intervalView/HeaderControls';
import type { SettingsSection } from '../components/Interval/FilterPanel';
import { ViewportProvider } from '../context/ViewportContext';
import { PageMapOverlayProvider } from '../context/PageMapOverlay';
import { ABOUT_ATLAS, ATLAS_HOME_PURPOSE, FREQUENCY_LABEL, SEARCH_SHORT_PLACEHOLDER, SETTINGS_SECTION_APPEARANCE, SETTINGS_SECTION_ROUTES_SHOWN } from '../../shared/noticeCopy';
import { atlasBrandText } from '../components/AtlasBrand';
import { DEFAULT_FREQUENT_GRADE } from '../../shared/frequentService';
import { DEFAULT_NIGHT_GRADE } from '../../shared/nightService';
import type { AppId } from '../../shared/appGate';
import { BACK_PLACES } from '../../shared/backLinks';

// The Studio pages are heavy; the top bar around them is what is on trial here (as in studioTabToggle.test.tsx).
// The files are stable identities across renders, as the real hook's fetched data is: distinct objects per render
// would re-fire Studio's publish effect forever through the rig's state.
vi.mock('../apps/studio/useDevFile', () => {
  const liveFile = { agencies: ['ttc', 'kingston'], coverage: { ttc: { hasVehicles: true }, kingston: { hasVehicles: false }, yrt: { hasVehicles: true }, mbta: { hasVehicles: false } } };
  const fleetFile = { agencies: ['kingston', 'hamilton'] };
  return { useDevFile: (url: string) => (url.includes('live') ? liveFile : fleetFile) };
});
vi.mock('../apps/studio/Live', () => ({ default: function LiveMock() { return <div>live panel</div>; } }));
vi.mock('../apps/studio/Fleet', () => ({ default: function FleetMock() { return <div>fleet panel</div>; } }));

const noop = () => {};
const EMPTY_CATALOG: never[] = [];
const filterPanelProps = {
  lightMode: true, setLightMode: noop, showMapLegend: false, setShowMapLegend: noop, dataSaver: false, setDataSaver: noop,
  hideSpan: false, setHideSpan: noop, hideLimitedService: false, setHideLimitedService: noop, livePollingOnly: false,
  setLivePollingOnly: noop, hideLowQuality: false, setHideLowQuality: noop,
};

type Mode = 'map' | 'history' | 'studioClosed' | 'studioPage';

/** App's top bar as App composes it: the shared bar, the map's portalled chips and gear, and Studio sharing the slots. */
function Rig({ initialMode }: { initialMode: Mode }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [query, setQuery] = useState('');
  const [headerEl, setHeaderEl] = useState<Element | null>(null);
  const [settingsEl, setSettingsEl] = useState<Element | null>(null);
  const [tabsEl, setTabsEl] = useState<Element | null>(null);
  const [sections, setSections] = useState<readonly SettingsSection[]>([]);
  const headerLeftRef = useRef<HTMLDivElement | null>(null);
  const searchBarRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchEnterRef = useRef<(() => void) | null>(null);
  const appLinksRef = useRef<HTMLDivElement | null>(null);
  const searchBlurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inStudio = mode === 'studioClosed' || mode === 'studioPage';
  const setActiveApp = (app: AppId) => {
    if (app === 'frequency') { setMode('map'); navigate('/'); }
  };
  return (
    <>
      <AppHeaderBar
        infoOpen={false} headerLeftRef={headerLeftRef} phoneSearchExpanded={false} topBarSqueezed={false}
        inLive={false} inHistory={mode === 'history'} inNight={false} inStudio={inStudio} setActiveApp={setActiveApp}
        navigate={navigate} inResearch={false} searchBarRef={searchBarRef} isPhone={false} phoneSearchCollapsed={false}
        compareActive={false} sidebarLeft={0} searchInputRef={searchInputRef} query={query} setQuery={setQuery}
        searchPlaceholder={SEARCH_SHORT_PLACEHOLDER} searchBlurTimer={searchBlurTimer} setSearchFocused={noop}
        searchEnterRef={searchEnterRef} handleSearchClear={() => setQuery('')} showLiveControl={false}
        liveAgencyCount={0} liveTabOn={false} liveHere={false} noteFor={noop}
        showHistoryControl={false} historyExploreAgencyCount={null} historyHere={false}
        compareOn={false} showCompareControl={false} viewTabsPortalRef={setTabsEl} appLinksRef={appLinksRef}
        appLinksOpen={false} setAppLinksOpen={noop} moreMenuPortalRef={noop} headerPortalRef={setHeaderEl}
        settingsPortalRef={setSettingsEl} toggleInfo={noop}
      />
      <HeaderControls
        headerPortalContainer={headerEl} settingsPortalContainer={settingsEl} studioSettingsSections={sections}
        showUi={mode === 'map'} hideFilterPanel={inStudio || mode === 'history'} nightServiceView={false}
        historyView={undefined} connectionsBar={null} studioFilters={mode === 'studioClosed'} studioPage={mode === 'studioPage'}
        selectedModes={new Set()} setSelectedModes={noop} allAgencies={[]} agencies={[]} selectedAgencies={new Set()}
        setSelectedAgenciesByUser={noop} bounds={null} maxHeadway={Infinity} setMaxHeadway={noop} day="Weekday"
        setDay={noop} period="all" setPeriod={noop} periodNow={undefined} frequentServiceView={false}
        frequentServiceDays={['Weekday']} setFrequentServiceDays={noop} frequentServiceFrequency={DEFAULT_FREQUENT_GRADE}
        setFrequentServiceFrequency={noop} frequentServiceWindow="daytime" setFrequentServiceWindow={noop}
        nightServiceFrequency={DEFAULT_NIGHT_GRADE} setNightServiceFrequency={noop} compareActive={false}
        connectionsBarControls={null} filterPanelProps={filterPanelProps} contextMetric={null}
        setContextMetric={noop} isLoading={false} stats={null}
      />
      {inStudio && <Studio agencyCatalog={EMPTY_CATALOG} tabsPortal={tabsEl} headerPortal={headerEl} onSettingsSections={setSections} active />}
      <button type="button" onClick={() => { setMode('studioClosed'); navigate('/studio'); }}>open studio</button>
      <button type="button" onClick={() => setMode(m => m === 'history' ? 'map' : 'history')}>history mode</button>
    </>
  );
}

function renderRig(entry: string, mode: Mode) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <ViewportProvider><PageMapOverlayProvider>
        <Rig initialMode={mode} />
      </PageMapOverlayProvider></ViewportProvider>
    </MemoryRouter>,
  );
}

// The gear's name is BACK_PLACES.settings, anchored so the open menu's own "Close settings" button is not also matched.
const settingsName = new RegExp(`^${BACK_PLACES.settings}$`, 'i');
const gear = () => screen.getByRole('button', { name: settingsName, hidden: true });
// The logo's spoken name is the brand words plus its purpose (AtlasLogo): "Atlas Internal by Civic Minds, home" on a
// dev build, without the mode word on public, so it comes from the same source the logo reads, not a retyped string.
const logo = () => screen.getByRole('button', { name: `${atlasBrandText()}, ${ATLAS_HOME_PURPOSE}` });
const info = () => screen.getByRole('button', { name: new RegExp(ABOUT_ATLAS) });
const searchInput = () => screen.getByLabelText(SEARCH_SHORT_PLACEHOLDER) as HTMLInputElement;
const frequencyChip = () => screen.getByRole('button', { name: new RegExp(FREQUENCY_LABEL), hidden: true });

// One element per shared control: leaving Studio for the map by the logo (the reported blink) must not swap the
// Settings gear, the info button, the logo, the search box or the map's own chips for fresh copies.
describe('top bar shared controls stay the same elements (Studio to map)', () => {
  it('Studio with no page open to the map by the logo keeps every shared control', async () => {
    renderRig('/studio', 'studioClosed');
    const gearBefore = await screen.findByRole('button', { name: settingsName });
    const logoBefore = logo();
    const infoBefore = info();
    const inputBefore = searchInput();
    const chipBefore = frequencyChip();
    // The gear's menu in Studio shows the general settings only: no Routes shown section.
    fireEvent.click(gearBefore);
    expect(await screen.findByText(SETTINGS_SECTION_APPEARANCE)).toBeTruthy();
    expect(screen.queryByText(SETTINGS_SECTION_ROUTES_SHOWN)).toBeNull();
    fireEvent.click(gearBefore);
    fireEvent.change(inputBefore, { target: { value: 'ttc' } });

    fireEvent.click(logoBefore);

    expect(gear()).toBe(gearBefore);
    expect(logo()).toBe(logoBefore);
    expect(info()).toBe(infoBefore);
    expect(searchInput()).toBe(inputBefore);
    expect(inputBefore.value).toBe('ttc');
    expect(frequencyChip()).toBe(chipBefore);
    // The same gear now shows the map's settings.
    fireEvent.click(gear());
    expect(await screen.findByText(SETTINGS_SECTION_ROUTES_SHOWN)).toBeTruthy();
    fireEvent.click(gear());

    // And back into Studio the same again.
    fireEvent.click(screen.getByText('open studio'));
    expect(gear()).toBe(gearBefore);
    expect(logo()).toBe(logoBefore);
    expect(info()).toBe(infoBefore);
    expect(searchInput()).toBe(inputBefore);
    expect(frequencyChip()).toBe(chipBefore);
  });

  it('a Studio page to the map by the logo keeps every shared control, chips folded under the page', async () => {
    renderRig('/studio/fleet/kingston', 'studioPage');
    const gearBefore = await screen.findByRole('button', { name: settingsName });
    const logoBefore = logo();
    const infoBefore = info();
    const inputBefore = searchInput();
    const chipBefore = frequencyChip();
    // The map's chips are folded away under the page (still the same elements).
    expect(chipBefore.closest('[data-mode-collapse="shut"]')).toBeTruthy();

    fireEvent.click(logoBefore);

    expect(gear()).toBe(gearBefore);
    expect(logo()).toBe(logoBefore);
    expect(info()).toBe(infoBefore);
    expect(searchInput()).toBe(inputBefore);
    expect(frequencyChip()).toBe(chipBefore);
    expect(chipBefore.closest('[data-mode-collapse="shut"]')).toBeNull();
  });

  it('switching Studio pages (Fleet to Live) keeps the gear the same element', async () => {
    const { container } = renderRig('/studio/fleet/kingston', 'studioPage');
    const gearBefore = await screen.findByRole('button', { name: settingsName });
    expect(await screen.findByText('fleet panel')).toBeTruthy();
    // Studio's tabs are the first buttons in the bar's tab slot (the logo is in the bar itself, outside the slot).
    const tabSlot = container.querySelector('[data-map-overlay="top-bar"]')!.querySelectorAll('button');
    const tabs = [...tabSlot].filter(b => /Live|Fleet|Schedules/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
    fireEvent.click(tabs[0]);
    expect(await screen.findByText('live panel')).toBeTruthy();
    expect(gear()).toBe(gearBefore);
  });

  it('a mode that hides the gear at rest folds the same element away and back (History)', async () => {
    renderRig('/', 'map');
    const gearBefore = await screen.findByRole('button', { name: settingsName });
    expect(gearBefore.closest('[data-mode-collapse="open"]')).toBeTruthy();

    fireEvent.click(screen.getByText('history mode'));
    expect(gear()).toBe(gearBefore);
    expect(gearBefore.closest('[data-mode-collapse="shut"]')).toBeTruthy();

    fireEvent.click(screen.getByText('history mode'));
    expect(gear()).toBe(gearBefore);
    expect(gearBefore.closest('[data-mode-collapse="open"]')).toBeTruthy();
  });
});

/**
 * CIV-6135: the bar's groups are click-through (#1467), so a button in them takes a mouse click only where something turns clicks back
 * on. fireEvent ignores that and clicked a dead gear, so this clicks as a mouse does: only where the styles let it. The rules are the
 * Tailwind classes the bar uses; jsdom passes pointer-events down to children as a browser does.
 */
describe('a mouse click reaches the Settings gear', () => {
  const mouseClick = (el: Element) => {
    expect(getComputedStyle(el).pointerEvents, 'the click goes through to the map').not.toBe('none');
    fireEvent.click(el);
  };
  const style = document.createElement('style');
  style.textContent = `.pointer-events-none { pointer-events: none } .pointer-events-auto { pointer-events: auto }
    [class*="[&>button]:pointer-events-auto"] > button { pointer-events: auto }`;
  beforeAll(() => { document.head.append(style); });
  afterAll(() => { style.remove(); });

  it.each([['the map', '/', 'map'], ['Studio', '/studio', 'studioClosed'], ['a Studio page', '/studio/schedules/kingston', 'studioPage']] as const)('on %s', async (_, entry, mode) => {
    renderRig(entry, mode);
    mouseClick(await screen.findByRole('button', { name: settingsName }));
    expect(await screen.findByText(SETTINGS_SECTION_APPEARANCE)).toBeTruthy();
  });
});
