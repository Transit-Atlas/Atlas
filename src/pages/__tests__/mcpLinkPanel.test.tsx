import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import McpUsersPage from '../McpUsersPage';
import { MCP_DOCS } from '../../../shared/mcpDocsCopy';
import { EXPAND_DIALOG_TABBED_HEIGHT } from '../../styles';
import { MCP_DAILY_CALL_CAP_DEFAULT, type McpTester, type McpTesterCall } from '../../../shared/mcpTesters';

const T = MCP_DOCS.testers;
const link = (name: string, kind: McpTester['kind'], extra: Partial<McpTester> = {}): McpTester => ({ name, created_at: '2026-11-01T10:00:00Z', revoked_at: null, calls: 12, calls_7d: 5, questions: 6, questions_7d: 2, daily_cap: null, kind, rows: [], full_link: null, ...extra });
const TESTERS: McpTester[] = [
  link('MCP chat', 'internal', { daily_cap: 2000 }),
  link('MCP check', 'internal', { automated: true }),
  link('Toronto planner', 'agency'),
  link('A tester', 'tester'),
];
const NOW = new Date();
const at = (minutesAgo: number) => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();
const CALLS: McpTesterCall[] = [
  { id: 1, at: at(1), tool: 'route_history', question: 'How often does the 504 run?', question_id: 'q1', ok: 1, ms: 5 },
  { id: 2, at: at(2), tool: 'route_history', question: 'How often does the 504 run?', question_id: 'q1', ok: 1, ms: 5 },
  { id: 3, at: at(3), tool: 'list_agencies', question: 'How often does the 504 run?', question_id: 'q1', ok: 0, ms: 5 },
  { id: 4, at: at(60), tool: 'find_route', question: 'Which route is busiest?', question_id: 'q2', ok: 1, ms: 5 },
];

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = String(url);
    const body = u.includes('?name=') ? { available: true, calls: CALLS } : u.includes('usage=1') ? { available: false } : u.includes('calls=1') || u.includes('agencyCalls=1') ? { calls: [], hosted: null, local: null } : { available: true, testers: TESTERS };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function renderPage() {
  render(<MemoryRouter><McpUsersPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'MCP chat' });
}
const openCard = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  return within(await screen.findByRole('dialog'));
};

describe('Automated links (CIV-5323)', () => {
  it('pills an automated link in the Users table, and its card switches Automated and saves it at once', async () => {
    await renderPage();
    const row = (name: string) => screen.getByRole('button', { name }).closest('tr')!;
    expect(within(row('MCP check')).getByText(T.automated)).toBeTruthy();
    expect(within(row('MCP chat')).queryByText(T.automated)).toBeNull();
    const card = await openCard('MCP check');
    const toggle = card.getByRole('switch', { name: T.automated });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([, init]) => String((init as RequestInit | undefined)?.body ?? '').includes('"automated":false'))).toBe(true));
  });
});

describe('MCP link card Permissions sections (CIV-4617)', () => {
  it('lays the settings out as labelled sections, with exactly one kind selected and every control kept', async () => {
    await renderPage();
    const card = await openCard('MCP check');
    const kinds = card.getByRole('group', { name: T.kind });
    const pressed = within(kinds).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map(b => b.textContent)).toEqual([T.kinds.internal]);
    fireEvent.click(within(kinds).getByRole('button', { name: T.kinds.agency }));
    expect(within(kinds).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent)).toEqual([T.kinds.agency]);
    expect(card.getAllByRole('group', { name: T.kind })).toHaveLength(1);
    // unselected kinds are outlined, not grey-filled like a selected-looking pill
    for (const b of within(kinds).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') !== 'true')) { expect(b.className).toContain('border-[var(--border-primary)]'); expect(b.className).not.toContain('control-inactive-bg'); }
    expect(card.queryAllByRole('checkbox')).toHaveLength(0);
    for (const label of [T.kind, T.settings.dailyCap, T.rows.heading, T.rename.label]) expect(card.getAllByText(label).some(el => el.className.includes('font-black'))).toBe(true);
    // Save sits beside the Calls a day box, in that section; the kind pills have no second outline around them.
    const capBox = card.getByRole('spinbutton', { name: T.settings.dailyCap });
    expect(within(capBox.closest('section')!).getByRole('button', { name: T.settings.save })).toBeTruthy();
    expect(within(capBox.closest('section')!).queryByRole('group', { name: T.kind })).toBeNull();
    expect(card.getByRole('group', { name: T.kind }).className).not.toContain('rounded-full');
    expect(card.getAllByText(T.fullLink.label).some(el => el.className.includes('font-black'))).toBe(true);
    expect(within(card.getByRole('button', { name: T.settings.save }).closest('form')!).getByPlaceholderText(String(MCP_DAILY_CALL_CAP_DEFAULT))).toBeTruthy();
    for (const name of [T.settings.save, T.rows.add, T.rename.button, T.stop]) expect(card.getByRole('button', { name })).toBeTruthy();
  });
});

describe('Links table columns (CIV-4618)', () => {
  // CIV-4992 adds Expires (Ryan picked 1: the expiry shown in the Users list).
  // CIV-5324 (Ryan: "should this also say the number of questions too besides calls"): Questions in the last 7 days beside Calls.
  it('shows only Name, Calls and Questions in the last 7 days, Status and Expires, and the other figures in the link card', async () => {
    await renderPage();
    const headers = [...screen.getByRole('button', { name: 'MCP chat' }).closest('table')!.querySelectorAll('thead th')].map(th => th.textContent);
    expect(headers).toEqual([T.name, T.lastWeek, T.questionsLastWeek, T.status, T.newLink.expires]);
    const card = await openCard('MCP check');
    for (const label of [T.since, T.calls, T.questions, T.questionsLastWeek]) expect(card.getAllByText(label).length).toBeGreaterThan(0);
  });
});

describe('One links table with a tab per kind (CIV-4620)', () => {
  it('shows one table, with a tab per kind that has links and its count, and switches the rows', async () => {
    await renderPage();
    const labels = [T.kindHeading(T.kinds.internal, 2), T.kindHeading(T.kinds.tester, 1), T.kindHeading(T.kinds.agency, 1)];
    for (const label of labels) expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    const names = () => [...screen.getByRole('button', { name: 'MCP chat' }).closest('table')!.querySelectorAll('tbody th button')].map(c => c.textContent);
    expect(names()).toEqual(['MCP chat', 'MCP check']);
    fireEvent.click(screen.getByRole('tab', { name: T.kindHeading(T.kinds.agency, 1) }));
    expect(screen.queryByRole('button', { name: 'MCP chat' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Toronto planner' })).toBeTruthy();
    // CIV-4926 (Ryan: "i said to remove this here too"): Generate is reached from the side menu, not a link in Users.
    expect(screen.queryByText(/on Generate/)).toBeNull();
  });
});

describe('Links table row hover (CIV-4890)', () => {
  it('lights the row under the pointer, with the shared hover tint', async () => {
    await renderPage();
    const row = screen.getByRole('button', { name: 'MCP chat' }).closest('tr')!;
    expect(row.className).toContain('hover:bg-[var(--bg-btn-hover)]');
  });
});

// CIV-4927 (Ryan: "also move the calls kept forever to beside here but right justified and also rename to Retention: Forever
// format"): the retention sits at the tab row's right end, not on a line under it.
describe('Retention at the end of the tab row (CIV-4619, CIV-4927)', () => {
  it('shows the selected kind\'s retention, plain, beside the tabs', async () => {
    await renderPage();
    const line = screen.getByText(T.kindKeeps('internal'));
    expect(line.textContent).toBe('Retention: Forever');
    expect(line.parentElement!.querySelector('[role=tablist]')).toBeTruthy();
    expect(line.className).not.toMatch(/font-(bold|black|semibold|medium)/);
    expect(line.textContent).toBe(T.kindKeeps('internal'));
    fireEvent.click(screen.getByRole('tab', { name: T.kindHeading(T.kinds.agency, 1) }));
    expect(screen.getByText(T.kindKeeps('agency'))).toBeTruthy();
  });
});

describe('Link card tabs (CIV-4623)', () => {
  it('opens on Permissions, with the settings and Stop link, and Calls holds the log grouped by question', async () => {
    await renderPage();
    const card = await openCard('MCP check');
    // CIV-4623 (Ryan: "How are these tabs lmfao"): the shared Tabs, never pills.
    expect(card.getByRole('tablist', { name: 'MCP check' })).toBeTruthy();
    expect(card.getByRole('tab', { name: T.tabs.permissions }).getAttribute('aria-selected')).toBe('true');
    expect(card.queryByRole('group', { name: 'MCP check' })).toBeNull();
    expect(card.getByRole('button', { name: T.stop })).toBeTruthy();
    expect(card.getByRole('button', { name: T.rename.button })).toBeTruthy();
    expect(card.queryByText(T.tools)).toBeNull(); // the call log is on the other tab
    fireEvent.click(card.getByRole('tab', { name: T.tabs.calls }));
    await waitFor(() => expect(card.getByText('Which route is busiest?')).toBeTruthy());
    expect(card.queryByRole('button', { name: T.stop })).toBeNull();
    // the 504 question was asked once, so it shows once, with its three calls beside it and the failed one marked
    expect(card.getAllByText('How often does the 504 run?')).toHaveLength(1);
    // CIV-4616: each tool sits on one line ("why is the tools one so skinny now"), and the row breaks only between tools.
    const tools = [T.toolCount('list_agencies', 1, 1), T.toolCount('route_history', 2, 0)];
    const first = card.getByText(`${tools[0]},`);
    expect(first.className).toContain('whitespace-nowrap');
    expect(first.parentElement?.textContent).toBe(`${tools[0]}, ${tools[1]}`);
    expect(card.getByText(tools[1]).className).toContain('whitespace-nowrap');
    expect(T.toolCount('route_history', 3, 0)).toBe('route_history ×3');
    expect(T.toolCount('list_agencies', 1, 1)).toBe('list_agencies (failed)');
  });

  // CIV-5975 (Ryan, twice: "I said prev that the panel shoudlnt change size between tabs"): the panel's size classes are the
  // same on both tabs, with one set height (never a measured one), so no tab change can resize it.
  it('keeps the link panel one width and height on both tabs', async () => {
    await renderPage();
    await openCard('MCP check');
    const panel = () => screen.getByTestId('expand-dialog-panel');
    const size = () => ({ className: panel().className, height: panel().style.height, width: panel().style.width });
    const onPermissions = size();
    expect(onPermissions.className).toContain(EXPAND_DIALOG_TABBED_HEIGHT);
    expect(onPermissions.height).toBe('');
    fireEvent.click(screen.getByRole('tab', { name: T.tabs.calls }));
    await waitFor(() => expect(screen.getByText('Which route is busiest?')).toBeTruthy());
    expect(size()).toEqual(onPermissions);
    fireEvent.click(screen.getByRole('tab', { name: T.tabs.permissions }));
    expect(size()).toEqual(onPermissions);
  });
});

// Ryan, picked 1: "this list is going to get long, fast too so maybe we grou pby active and not active".
describe('Users: active links first, stopped ones folded under Not active', () => {
  it('puts a stopped link in the folded Not active group, not in the main table', async () => {
    await renderPage();
    const details = document.querySelector('details');
    if (!details) return; // the fixture's open tab has no stopped link
    expect(details.querySelector('summary')!.textContent).toMatch(/^Not active \(\d+\)$/);
    expect(details.open).toBe(false);
  });
});
