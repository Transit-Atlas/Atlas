import { useCallback, useEffect, useState } from 'react';
import { MISSING_VALUE } from '../../shared/missingValue';
import { dateTimeText, recentDateTimeText, shortDate } from '../../shared/dateText';
import { listIn, MCP_TESTERS_API_URL, MCP_DAILY_CALL_CAP_DEFAULT, MCP_CALL_TOOLS_SHOWN, MCP_USAGE_DAY_CHOICES, MCP_USAGE_DAYS_DEFAULT, type McpUsageDayChoice, type McpTester, groupCallsByQuestion, type McpQuestionCalls, type McpTesterCall, type McpUsageResponse } from '../../shared/mcpTesters';
import SparkTile from '../components/charts/SparkTile';
import ScatterPlot from '../components/charts/ScatterPlot';
import PillGroup from '../components/ui/PillGroup';
import Tabs from '../components/ui/Tabs';
import InlineList from '../components/ui/InlineList';
import { STORY_CHART_PANEL } from './pageStyles';
import { countText, percentText } from '../../shared/numberText';
import { linkAppShares, MCP_CHECKS_KEY, MCP_UNKNOWN_APP_KEY, mcpClientAppName, mcpClientKey } from '../../shared/mcpTestTally';
import { callTotals, MCP_OTHER_APPS_KEY, withOtherApps, type McpCallTotal, type McpCallsResponse } from '../../shared/mcpCallLog';
import { localDayText } from '../../shared/dateText';
import McpPageLayout from './McpPageLayout';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import CodeBlock, { CODE } from '../components/ui/CodeBlock';
import DataTable, { figureColumn, nameColumn, type DataTableColumn } from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import ExpandDialog from '../components/ui/ExpandDialog';
import Pill from '../components/ui/Pill';
import ArrowLink from '../components/ui/ArrowLink';
import Toggle from '../components/ui/Toggle';
import Tag from '../components/ui/Tag';
import { CardDivider, CardSectionLabel } from '../components/Interval/cardUi';
import { CARD_NOTE, CARD_NOTICE, EXPAND_DIALOG_NARROW_WIDTH, EXPAND_DIALOG_WIDTH, FORM_FIELD } from '../styles';
import { closeLabel, LIVE_FEED_STATE_LABEL } from '../../shared/noticeCopy';
import { LiveStatusDot } from '../apps/live/components/LiveStatusPill';
import { useMcpDataFreshness, type McpDataFreshness } from '../hooks/useMcpDataFreshness';
import { SERVER_VERSION, TOOL_SUMMARIES } from '../../mcp/toolDefs';
import { MCP_DOCS as C, MCP_TESTERS_SECTION_ID } from '../../shared/mcpDocsCopy';
import { MCP_AGENCY_CALLS_SHOWN, MCP_DATA_KINDS, MCP_LINK_KINDS, MCP_LINK_KIND_AGENCY, MCP_LINK_KIND_DEFAULT, MCP_LINK_KIND_KEPT, MCP_ROW_CITY_MAX, type McpAgencyCall, type McpDataKind, type McpLinkChange, type McpLinkKind } from '../../shared/mcpLinks';
import { tabTitle } from '../../shared/pageNames';
import { included, MCP_INCLUDES, usageDaysFor, type McpInclude } from '../../shared/mcpInclude';
import { changeLink } from './mcpLinkChange';
import { truncateAtWord } from '../../shared/seoText';

/**
 * CIV-1900: the internal docs page for the Atlas Studio MCP (dev server only, linked from /internal). The tool list and
 * the setup steps are their own pages (CIV-4535), linked under the On this page menu (CIV-4614); the words are in shared/mcpDocsCopy.ts.
 */

// The "On this page" menu and each section heading are the same one word (Ryan, 2026-11-22; CIV-4535, Editorial's list).
// Ryan: "this page is so chaotic right now and so complex and so difficult to visually look at" … "Why not make a page for
// Users and Analytrics": the MCP page is the overview (version, intro, freshness); Users and Analytics are their own pages.
export const SECTIONS = [
  { id: 'mcp-freshness', label: C.contents.freshness },
  { id: MCP_TESTERS_SECTION_ID, label: C.contents.testers },
  { id: 'mcp-usage', label: C.contents.usage },
  { id: 'mcp-rounds', label: C.contents.tests },
  { id: 'mcp-questions', label: C.contents.questions },
  { id: 'mcp-calls', label: C.contents.calls },
] as const;

// #1671: the same lead style as the other internal pages.
export const PARAGRAPH = PAGE_LEAD;
// Ryan, 2026-11-22: the testers table's headers and cells all start on their top line (a wrapped header's second line
// hangs below), so a two-line figure doesn't leave the names floating mid-row.

export function Section({ id, children }: { id: (typeof SECTIONS)[number]['id']; children: React.ReactNode }) {
  return (
    <section className="mt-12" aria-labelledby={id}>
      <SectionTitle id={id}>{SECTIONS.find(s => s.id === id)!.label}</SectionTitle>
      {children}
    </section>
  );
}

/** CIV-4535 B: Editorial's freshness table (Data | How current). */
type FreshnessRow = (typeof C.freshness.rows)[number];
/** CIV-4892: the freshness each row's dot reads, in the rows' order (Schedules, Live now, Live past). */
const FRESHNESS_ROW_KEYS = ['schedules', 'liveNow', 'livePast'] as const satisfies readonly (keyof McpDataFreshness)[];
/** CIV-4892 (Ryan picked a dot on each row): Live's status dot before each row's name, from that data's real freshness. */
const freshnessColumns = (f: McpDataFreshness): DataTableColumn<FreshnessRow>[] => [
  { key: 'data', header: C.freshness.data, rowHeader: true, className: 'font-normal', cell: r => {
    const status = f[FRESHNESS_ROW_KEYS[C.freshness.rows.indexOf(r)]];
    return (
      <span className="inline-flex items-center gap-2">
        {status && <span title={LIVE_FEED_STATE_LABEL[status]} aria-label={LIVE_FEED_STATE_LABEL[status]} role="img" className="inline-flex"><LiveStatusDot status={status} /></span>}
        {r.data}
      </span>
    );
  } },
  { key: 'current', header: C.freshness.current, align: 'left', cell: r => r.current },
];

const T = C.testers;
/** The link card's call log: a compact When and a narrow Tool, so Question gets the rest. */
const CALL_WHEN_REM = 9;
const CALL_TOOL_REM = 16;
const when = (iso: string) => dateTimeText(iso) ?? MISSING_VALUE;


const FIELD = `${FORM_FIELD} min-w-0 flex-1`;
/** The text boxes in the link card: one width, so they start and end in the same place. */
const FORM_INPUT = `${FIELD} w-56 flex-none`;
/**
 * CIV-4617: a labelled section of the link card, laid out as the route and agency cards lay theirs out: the shared small
 * section label over its content, a shared divider between sections.
 */
function CardSection({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <>
      <CardDivider className="my-4" />
      <section>
        {label && <CardSectionLabel>{label}</CardSectionLabel>}
        {children}
      </section>
    </>
  );
}
/** The shared outline pill as the card's action button (Save, Rename, Add row, Remove, Stop link). */
export const ACTION_PILL = { tone: 'control', size: 'segment', 'aria-pressed': undefined, className: 'disabled:opacity-40 disabled:cursor-default' } as const;
/** CIV-4819: tools with a failed call come first, so "+X more" never hides a failure; the rest keep their order. */
export const failedFirst = <T extends { failed: number }>(tools: readonly T[]): T[] => [...tools.filter(t => t.failed), ...tools.filter(t => !t.failed)];
const kindOf = (t: McpTester): McpLinkKind => t.kind ?? MCP_LINK_KIND_DEFAULT;
export const KIND_OPTIONS = MCP_LINK_KINDS.map(k => [k, T.kinds[k]] as const);

/**
 * CIV-4222, CIV-4237 (Ryan, 2026-12-05: "I don't think any links should be hardcoded right"): a link's own settings, kept
 * on its record: its kind (how long its calls are kept) and its daily cap (blank: the shared one).
 */
function LinkSettings({ tester, onSaved }: { tester: McpTester; onSaved: () => void }) {
  const S = T.settings;
  const [kind, setKind] = useState<McpLinkKind>(kindOf(tester));
  const [cap, setCap] = useState(tester.daily_cap ? String(tester.daily_cap) : '');
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const capValue = cap.trim() ? Number(cap) : null;
  const capOk = capValue === null || (Number.isInteger(capValue) && capValue > 0);
  // CIV-5323: Automated saves as soon as it is switched, like a setting, not with the cap's Save.
  const [automated, setAutomated] = useState(tester.automated === true);
  const saveAutomated = async (next: boolean) => {
    setAutomated(next); setState('busy');
    const r = await changeLink({ action: 'settings', name: tester.name, automated: next });
    if (!r.ok) setAutomated(!next);
    setState(r.ok ? 'idle' : 'failed');
    if (r.ok) onSaved();
  };
  const save = async () => {
    setState('busy');
    const r = await changeLink({ action: 'settings', name: tester.name, kind, dailyCap: capValue });
    setState(r.ok ? 'idle' : 'failed');
    if (r.ok) onSaved();
  };
  return (
    // CIV-4617 (Ryan: "could still be reorg'd fuether looks not great as is not like the rest of the atlas ui"): Kind and
    // Calls a day are each their own labelled section, the pills without a second outline, Save beside the box it saves.
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <CardSection label={T.kind}>
        <PillGroup tone="outline" label={T.kind} value={kind} onChange={setKind} options={KIND_OPTIONS} />
      </CardSection>
      <CardSection label={T.automated}>
        <Toggle on={automated} label={T.automated} onToggle={() => void saveAutomated(!automated)} />
      </CardSection>
      <CardSection label={S.dailyCap}>
        <div className="flex flex-wrap items-center gap-3">
          <input type="number" min={1} step={1} value={cap} onChange={e => setCap(e.target.value)} aria-label={S.dailyCap} placeholder={countText(MCP_DAILY_CALL_CAP_DEFAULT)} className={`${FIELD} w-24 flex-none`} />
          <Pill {...ACTION_PILL} submit disabled={state === 'busy' || !capOk}>{S.save}</Pill>
          {state === 'failed' && <span className={CARD_NOTICE} role="alert">{S.failed}</span>}
        </div>
      </CardSection>
    </form>
  );
}

/** CIV-4618: the figures the links table no longer shows, as one compact line at the top of the card, under the table's own labels. */
/**
 * CIV-5529 (Ryan: "for each mcp url can we track where ppl use it", picked 1): the link's calls per app, from the calls
 * already logged ("Claude · Web 80%, Codex · CLI 20%"). No location and nothing new collected. Hidden before the server sends it.
 */
function LinkApps({ tester }: { tester: McpTester }) {
  const shares = tester.apps ? linkAppShares(tester.apps) : [];
  if (!shares.length) return null;
  return (
    // The same figure line as LinkFigures above it.
    <dl className="flex gap-1.5 text-xs">
      <dt className="text-[var(--text-muted)]">{T.apps}</dt>
      <dd className="text-[var(--text-primary)]">{shares.map(s => T.appShare(clientName(s.key), percentText(s.share))).join(', ')}</dd>
    </dl>
  );
}

function LinkFigures({ tester }: { tester: McpTester }) {
  const figures: [string, string][] = [
    [T.since, localDayText(tester.created_at) ?? MISSING_VALUE],
    [T.calls, countText(tester.calls)],
    [T.questions, tester.questions == null ? MISSING_VALUE : countText(tester.questions)],
    [T.questionsLastWeek, tester.questions_7d == null ? MISSING_VALUE : countText(tester.questions_7d)],
  ];
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
      {figures.map(([label, value]) => <div key={label} className="flex gap-1.5"><dt className="text-[var(--text-muted)]">{label}</dt><dd className="text-[var(--text-primary)]">{value}</dd></div>)}
    </dl>
  );
}

/**
 * CIV-5530 (Ryan: "what if we do a sparkline or two in here too like its so wide and so much blank space", picked 1): the link's
 * Questions and Calls over the last 7 days, two shared sparkline tiles side by side at the top of its dialog.
 */
function LinkUsage({ name }: { name: string }) {
  const [usage, setUsage] = useState<McpUsageResponse | null>(null);
  useEffect(() => {
    setUsage(null);
    fetch(`${MCP_TESTERS_API_URL}?usage=1&name=${encodeURIComponent(name)}`).then(r => r.json() as Promise<McpUsageResponse>).then(setUsage).catch(() => setUsage({ available: false }));
  }, [name]);
  if (!usage?.available) return null;
  const L = T.linkUsage;
  const tile = (label: string, key: 'questions' | 'calls') => (
    <SparkTile label={label} days={usage.days.map(d => ({ date: d.date, value: d[key] }))} totalLabel={L.total} latestLabel={L.latest}
      dayText={d => L.day(shortDate(d.date) ?? d.date, d.value)} />
  );
  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-3">{tile(T.questions, 'questions')}{tile(T.calls, 'calls')}</div>
      {!usage.complete && <p className={`mt-1 ${CARD_NOTE}`}>{L.partial}</p>}
    </div>
  );
}

/** CIV-4237: an Internal link's full link with the Copy button, or, where it wasn't kept, a box to paste it into. */
function FullLink({ tester, onSaved }: { tester: McpTester; onSaved: () => void }) {
  const F = T.fullLink;
  const [link, setLink] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  if (kindOf(tester) !== MCP_LINK_KIND_KEPT || tester.revoked_at) return null;
  if (tester.full_link) return <CardSection label={F.label}><CodeBlock text={tester.full_link} /></CardSection>;
  const keep = async () => {
    setState('busy');
    const r = await changeLink({ action: 'settings', name: tester.name, link: link.trim() });
    setState(r.ok ? 'idle' : 'failed');
    if (r.ok) { setLink(''); onSaved(); }
  };
  return (
    <CardSection label={F.label}>
      <form className="flex max-w-xl flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void keep(); }}>
        <span className={`w-full ${CARD_NOTICE}`}>{F.missing}</span>
        <input type="password" autoComplete="off" value={link} onChange={e => setLink(e.target.value)} aria-label={F.label} className={FIELD} />
        <Pill {...ACTION_PILL} submit disabled={state === 'busy' || !link.trim()}>{F.save}</Pill>
        {state === 'failed' && <span className={CARD_NOTICE} role="alert">{F.failed}</span>}
      </form>
    </CardSection>
  );
}

/** CIV-4237: a link's rows (one city each, with the data kinds it opens), with Add row and Remove. */
/**
 * CIV-5531: a row's city and its data kinds, the one set of controls the link dialog and the Generate page share. Not a
 * form of its own, so it can sit inside Generate's form.
 */
export function RowFields({ city, onCity, kinds, onKinds }: { city: string; onCity: (c: string) => void; kinds: McpDataKind[]; onKinds: (k: McpDataKind[]) => void }) {
  const R = T.rows;
  const toggle = (k: McpDataKind) => onKinds(kinds.includes(k) ? kinds.filter(x => x !== k) : MCP_DATA_KINDS.filter(x => x === k || kinds.includes(x)));
  return (
    <>
      <input type="text" value={city} onChange={e => onCity(e.target.value)} aria-label={R.city} placeholder={R.city} maxLength={MCP_ROW_CITY_MAX} className={FORM_INPUT} />
      <div className="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label={R.heading}>
        {MCP_DATA_KINDS.map(k => <div key={k} className="flex items-center gap-2"><Toggle on={kinds.includes(k)} onToggle={() => toggle(k)} label={R.dataKinds[k]} /><span className={CARD_NOTE}>{R.dataKinds[k]}</span></div>)}
      </div>
    </>
  );
}

function LinkRows({ tester, onSaved }: { tester: McpTester; onSaved: () => void }) {
  const R = T.rows;
  const [city, setCity] = useState('');
  const [kinds, setKinds] = useState<McpDataKind[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const rows = tester.rows ?? [];
  const run = async (c: McpLinkChange) => {
    setState('busy');
    const r = await changeLink(c);
    setState(r.ok ? 'idle' : 'failed');
    if (r.ok) { setCity(''); setKinds([]); onSaved(); }
    return r.ok;
  };
  return (
    <CardSection label={R.heading}>
      {!rows.length ? <p className={CARD_NOTICE}>{R.none}</p> : (
        <>
          <ul className="flex flex-col gap-1.5 text-sm text-[var(--text-primary)]">
            {rows.map(r => (
              <li key={r.id} className="flex flex-wrap items-center gap-3">
                {R.row(r.city, r.kinds.map(k => R.dataKinds[k]).join(', '))}
                <Pill {...ACTION_PILL} disabled={state === 'busy'} onClick={() => void run({ action: 'removeRow', name: tester.name, id: r.id })}>{R.remove}</Pill>
              </li>
            ))}
          </ul>
          <p className={`mt-2 ${CARD_NOTICE}`}>{R.stored}</p>
        </>
      )}
      <form className="mt-3 flex flex-col items-start gap-3" onSubmit={e => { e.preventDefault(); void run({ action: 'addRow', name: tester.name, city: city.trim(), kinds }); }}>
        <RowFields city={city} onCity={setCity} kinds={kinds} onKinds={setKinds} />
        <div className="flex flex-wrap items-center gap-3">
          <Pill {...ACTION_PILL} submit disabled={state === 'busy' || !city.trim() || !kinds.length}>{R.add}</Pill>
          {state === 'failed' && <span className={CARD_NOTICE} role="alert">{R.failed}</span>}
        </div>
      </form>
    </CardSection>
  );
}

/** CIV-4237: a new name for a link; its past calls and rows move with it, and the link itself doesn't change. */
function RenameLink({ tester, onRenamed }: { tester: McpTester; onRenamed: (to: string) => void }) {
  const N = T.rename;
  const [to, setTo] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const rename = async () => {
    const next = to.trim();
    if (!next || next === tester.name || !window.confirm(N.confirm(tester.name, next))) return;
    setState('busy');
    const r = await changeLink({ action: 'rename', name: tester.name, to: next });
    setState(r.ok ? 'idle' : 'failed');
    if (r.ok) { setTo(''); onRenamed(next); }
  };
  return (
    <CardSection label={N.label}>
      <form className="flex flex-wrap items-center gap-3" onSubmit={e => { e.preventDefault(); void rename(); }}>
        <input type="text" value={to} onChange={e => setTo(e.target.value)} aria-label={N.label} maxLength={60} className={FORM_INPUT} />
        <Pill {...ACTION_PILL} submit disabled={state === 'busy' || !to.trim()}>{N.button}</Pill>
        {state === 'failed' && <span className={CARD_NOTICE} role="alert">{N.failed}</span>}
      </form>
    </CardSection>
  );
}

export function Testers() {
  const [testers, setTesters] = useState<McpTester[] | null | 'unavailable'>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [kindTab, setKindTab] = useState<McpLinkKind | null>(null);
  const [calls, setCalls] = useState<McpTesterCall[] | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const [stopError, setStopError] = useState(false);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload(n => n + 1);
  const [cardTab, setCardTab] = useState<'permissions' | 'calls'>('permissions');
  const closeOpen = useCallback(() => setOpen(null), []);
  useEffect(() => {
    fetch(MCP_TESTERS_API_URL).then(r => r.json()).then(d => setTesters(listIn<McpTester>(d, 'testers') ?? 'unavailable')).catch(() => setTesters('unavailable'));
  }, [reload]);
  const stop = async (name: string) => {
    if (!window.confirm(T.confirmStop(name))) return;
    setStopping(name); setStopError(false);
    const r = await changeLink({ action: 'stop', name });
    setStopping(null);
    if (r.ok) refresh(); else setStopError(true);
  };
  useEffect(() => {
    if (!open) return;
    setCalls(null);
    fetch(`${MCP_TESTERS_API_URL}?name=${encodeURIComponent(open)}`).then(r => r.json()).then(d => setCalls(listIn<McpTesterCall>(d, 'calls') ?? [])).catch(() => setCalls([]));
  }, [open, reload]);
  if (testers === 'unavailable') return <p className={PARAGRAPH}>{T.unavailable}</p>;
  if (testers === null) return <p className={PARAGRAPH}>{T.loading}</p>;

  // CIV-4618 (Ryan: "bc we have the card open then we dont need *all* this shown in this table"): the table keeps Name, the
  // last 7 days (calls, and questions: CIV-5324) and Status; the other figures are at the top of the link's card.
  const testerColumns: DataTableColumn<McpTester>[] = [
    { key: 'name', header: T.name, rowHeader: true, className: 'font-normal', cell: t => <span className="whitespace-nowrap"><button type="button" className="whitespace-nowrap text-left underline" aria-haspopup="dialog" onClick={() => { setOpen(t.name); setCardTab('permissions'); }}>{t.name}</button>{t.automated && <Tag size="faint" className="ml-1.5">{T.automated}</Tag>}</span> },
    figureColumn({ key: 'lastWeek', header: T.lastWeek, cell: t => t.calls_7d ?? MISSING_VALUE }),
    // CIV-5324 (Ryan: "should this also say the number of questions too besides calls"): distinct question_id, the card's own figure.
    figureColumn({ key: 'questionsLastWeek', header: T.questionsLastWeek, cell: t => t.questions_7d ?? MISSING_VALUE }),
    { key: 'status', header: T.status, cell: t => (t.revoked_at ? T.revoked : T.active) },
    // CIV-4992: when the link stops working; a link with none (every link made before expiry) reads Never.
    { key: 'expires', header: T.newLink.expires, cell: t => (t.expires_at ? shortDate(t.expires_at) ?? MISSING_VALUE : T.newLink.expiryChoice(null)) },
  ];
  // CIV-4616 (Ryan, twice: "should the question not be the widest column here"): Question takes the width, When is compact.
  // CIV-4623: one row per question, with its tool calls beside it.
  const callColumns: DataTableColumn<McpQuestionCalls>[] = [
    { key: 'when', header: T.when, width: CALL_WHEN_REM, cell: c => <span className="whitespace-nowrap">{recentDateTimeText(c.at) ?? MISSING_VALUE}</span> },
    { key: 'question', header: T.question, align: 'left', grow: true, cell: c => c.question ?? T.noQuestion },
    // CIV-4616 (Ryan: "why is the tools one so skinny now idgi omfg"): each tool's name and count stay on one line, and a
    // row of several tools breaks only between them; CIV-4819 (Ryan: "first 3 actually the +x more after that"): the first
    // MCP_CALL_TOOLS_SHOWN tools, then "+X more"; Tools keeps CALL_TOOL_REM so a row takes two or three lines, not six.
    { key: 'tools', header: T.tools, align: 'left', width: CALL_TOOL_REM, cell: c => <InlineList minRem={CALL_TOOL_REM} limit={MCP_CALL_TOOLS_SHOWN} more={T.moreTools} items={failedFirst(c.tools).map(t => ({ key: t.tool, text: T.toolCount(t.tool, t.count, t.failed) }))} /> },
  ];
  // CIV-4620 (Ryan: "this could be a single table w tabs or smth too if easier/better"): one table with a tab per kind, each
  // with its count; a kind with no links has no tab. The kind is the link's own record (CIV-4237), never its name.
  // CIV-4927 (Ryan: one "Users" section; "rename Outside tester to External then put it beside Internal"): Internal, External,
  // Agency, every kind with its tab, empty or not.
  const groups = MCP_LINK_KINDS.map(kind => ({ kind, links: testers.filter(t => kindOf(t) === kind) }));
  const shown = groups.find(g => g.kind === kindTab) ?? groups.find(g => g.links.length) ?? groups[0];
  const openLink = testers.find(t => t.name === open);
  const active = shown.links.filter(t => !t.revoked_at), stopped = shown.links.filter(t => t.revoked_at);
  return (
    <>
      <p className={PARAGRAPH}>{T.intro}</p>
      <div className="mt-6">
        {/* CIV-4927 (Ryan: "also move the calls kept forever to beside here but right justified"): the kind's retention sits at the tab row's right end. */}
        <Tabs label={T.kind} value={shown.kind} onChange={setKindTab} options={groups.map(g => [g.kind, T.kindHeading(T.kinds[g.kind], g.links.length)] as const)} end={T.kindKeeps(shown.kind)} />
        {shown.links.length ? (
          <>
            {/* CIV-4890 (Ryan: "if i hover over one of the rows should it highlguthe row so its easier to see ont his mcp page only"):
                the row under the pointer lights up; -mx-2 keeps the text in line with the tint's inner space.
                Ryan, picked 1 ("this list is going to get long, fast too so maybe we grou pby active and not active"): the links
                that still work, then the stopped ones folded under "Not active". */}
            {active.length > 0 && <div className="mt-4 -mx-2"><ScrollX>
              <DataTable layout="page" alignTop rowHover columns={testerColumns} rows={active} rowKey={t => t.name} caption={T.kinds[shown.kind]} />
            </ScrollX></div>}
            {stopped.length > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-bold text-[var(--text-muted)]">{T.notActive(stopped.length)}</summary>
                <div className="mt-2 -mx-2"><ScrollX>
                  <DataTable layout="page" alignTop rowHover columns={testerColumns} rows={stopped} rowKey={t => t.name} caption={T.notActive(stopped.length)} />
                </ScrollX></div>
              </details>
            )}
          </>
        ) : <p className={PARAGRAPH}>{T.noneOfKind(T.kinds[shown.kind])}</p>}
        {/* CIV-4927: the Agency links' latest calls sit under the Agency tab (was the Agency section); none while there are no Agency links. */}
        {shown.kind === MCP_LINK_KIND_AGENCY && shown.links.length > 0 && <div className="mt-8"><AgencyCalls /></div>}
      </div>
      {/* Ryan, 2026-12-05: "maybe instead of this opening in a drop down it opens in a pop up panel or smth bc this is too
          much too long idk": a link's latest questions and settings open in the shared dialog, so the table stays short. */}
      {openLink && (
        <ExpandDialog fixedHeight title={openLink.name} ariaLabel={openLink.name} closeLabel={closeLabel(openLink.name)} onClose={closeOpen} width={cardTab === 'permissions' ? EXPAND_DIALOG_NARROW_WIDTH : EXPAND_DIALOG_WIDTH}>
          <div className="mt-4">
            {/* CIV-4623 (Ryan: "How are these tabs lmfao"): the shared underlined Tabs, not pills. */}
            <Tabs label={openLink.name} value={cardTab} onChange={setCardTab} options={[['permissions', T.tabs.permissions], ['calls', T.tabs.calls]] as const} />
            {cardTab === 'permissions' ? (
              <>
                <LinkUsage name={openLink.name} />
                {/* CIV-5529: the app breakdown under the two tiles (CIV-5530's layout). */}
                <div className="mt-2"><LinkApps tester={openLink} /></div>
                <div className="mt-4"><LinkFigures tester={openLink} /></div>
                <FullLink tester={openLink} onSaved={refresh} />
                {/* CIV-5530 (Ryan picked 1: a narrower dialog): the settings in one column under the sparklines. */}
                <LinkSettings tester={openLink} onSaved={refresh} />
                <LinkRows tester={openLink} onSaved={refresh} />
                <RenameLink tester={openLink} onRenamed={to => { setOpen(to); refresh(); }} />
                {/* CIV-2944: Stop link sits in the tester's own view, not beside every row. */}
                {!openLink.revoked_at && <CardSection><Pill {...ACTION_PILL} disabled={stopping != null} onClick={() => void stop(openLink.name)}>{T.stop}</Pill></CardSection>}
              </>
            ) : calls === null ? <p className={PARAGRAPH}>{T.loading}</p> : !calls.length ? <p className={PARAGRAPH}>{T.noCalls}</p> : (
              // CIV-4623 (Ryan: "i dont like having to scroll here"): the card fits the window. CIV-4926: the fixed-height panel scrolls
              // this list itself, so no inner scroller takes focus (the box on Calls).
              <div className="mt-4"><ScrollX><DataTable layout="page" columns={callColumns} rows={groupCallsByQuestion(calls)} rowKey={c => c.key} caption={openLink.name} /></ScrollX></div>
            )}
          </div>
        </ExpandDialog>
      )}
      {stopError && <p className={PARAGRAPH} role="alert">{T.stopFailed}</p>}
      {/* CIV-4926 (Ryan: "i said to remove this here too"): links are made on Generate, reached from the side menu. */}
    </>
  );
}

const AG = C.agency;
/** An answer's first words, cut at a word with an ellipsis, for its collapsed row (the whole answer opens below). */
const ANSWER_PREVIEW_CHARS = 80;
const answerPreview = (text: string) => (text.length <= ANSWER_PREVIEW_CHARS ? text : `${truncateAtWord(text, ANSWER_PREVIEW_CHARS)}…`);
/** CIV-4237: the Agency links' latest calls, each with what was asked, the tool and the answer. */
function AgencyCalls() {
  const [calls, setCalls] = useState<McpAgencyCall[] | null | 'unavailable'>(null);
  useEffect(() => {
    fetch(`${MCP_TESTERS_API_URL}?agencyCalls=1`).then(r => r.json()).then(d => setCalls(listIn<McpAgencyCall>(d, 'calls') ?? 'unavailable')).catch(() => setCalls('unavailable'));
  }, []);
  if (calls === 'unavailable') return <p className={PARAGRAPH}>{T.unavailable}</p>;
  if (calls === null) return <p className={PARAGRAPH}>{T.loading}</p>;
  if (!calls.length) return <p className={PARAGRAPH}>{AG.none}</p>;
  const columns: DataTableColumn<McpAgencyCall>[] = [
    { key: 'when', header: AG.when, cell: c => when(c.at) },
    { key: 'link', header: AG.link, rowHeader: true, align: 'left', className: 'font-normal', cell: c => c.tester },
    { key: 'question', header: AG.question, align: 'left', cell: c => c.question ?? T.noQuestion },
    { key: 'tool', header: AG.tool, align: 'left', cell: c => <>{c.tool}{Number(c.ok) ? '' : ` (${T.failed})`}</> },
    { key: 'answer', header: AG.answer, align: 'left', cell: c => <details><summary className="cursor-pointer text-xs">{answerPreview(c.result)}</summary><pre className={`${CODE} mt-2 max-h-80 whitespace-pre-wrap`}>{c.result}</pre></details> },
  ];
  return (
    <>
      <p className={PARAGRAPH}>{AG.intro(MCP_AGENCY_CALLS_SHOWN)}</p>
      <div className="mt-4"><ScrollX><DataTable layout="page" alignTop columns={columns} rows={calls} rowKey={c => c.id} caption={C.contents.agency} /></ScrollX></div>
    </>
  );
}

const U = C.usage;

/** Questions per day, all testers together, read through the local API (`?usage`), at the bottom of the page. */
/** CIV-5502: `include`, the groups the page's Include menu picks (every group when not given). */
export function Usage({ include = MCP_INCLUDES }: { include?: readonly McpInclude[] }) {
  const [usage, setUsage] = useState<McpUsageResponse | null>(null);
  const [days, setDays] = useState<McpUsageDayChoice>(MCP_USAGE_DAYS_DEFAULT);
  useEffect(() => {
    fetch(`${MCP_TESTERS_API_URL}?usage=1`).then(r => r.json() as Promise<McpUsageResponse>).then(setUsage).catch(() => setUsage({ available: false }));
  }, []);
  if (usage == null) return <p className={PARAGRAPH}>{T.loading}</p>;
  if (!usage.available) return <p className={PARAGRAPH}>{T.unavailable}</p>;
  if (!usage.days.length) return <p className={PARAGRAPH}>{U.none}</p>;
  const shown = usageDaysFor(usage, include).slice(-days);
  return (
    <>
      <p className={PARAGRAPH}>{U.intro}</p>
      <div className="mt-4 flex">
        <PillGroup outlined label={U.daysLabel} value={days} onChange={setDays} options={MCP_USAGE_DAY_CHOICES.map(d => [d, U.days(d)] as const)} />
      </div>
      {/* CIV-5526 (Ryan: "ngl this is ugly hsould we make it a sparkline instead", picked 1: "two sparklines side by side"):
          Questions and Calls as the shared SparkTile (CIV-5530's), each with its total over the days shown and the latest day. */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {([[T.questions, 'questions'], [T.calls, 'calls']] as const).map(([label, key]) => (
          <SparkTile key={key} label={label} days={shown.map(d => ({ date: d.date, value: d[key] }))} totalLabel={() => U.total(days)} latestLabel={T.linkUsage.latest}
            dayText={d => T.linkUsage.day(shortDate(d.date) ?? d.date, d.value)} />
        ))}
      </div>
      {!usage.complete && <p className={PARAGRAPH}>{U.partial}</p>}
      {!usage.byTags && <p className={PARAGRAPH}>{C.include.notSplit}</p>}
    </>
  );
}

export const TT = C.tests;

const CL = C.calls;
/** CIV-4622: an app's friendly name with its raw client name beside it, muted; a client with no friendly name shows just the raw one. */
/**
 * CIV-5501 (Ryan: "then is there not a better way to name it"): an app's plain name, with the raw client name it logged as
 * the hover text; a client with no plain name shows the raw one.
 */
/** An app key's name as the App list shows it (CIV-5529 shares it with each link's app breakdown). */
function clientName(key: string | null): string {
  if (key == null) return CL.unknownApp;
  if (key === MCP_OTHER_APPS_KEY) return CL.otherApps;
  if (key === MCP_UNKNOWN_APP_KEY) return CL.unnamedApp;
  return (key === MCP_CHECKS_KEY ? CL.checksApp : mcpClientAppName(key)) ?? key;
}
function clientCell(t: McpCallTotal) {
  const name = clientName(t.key);
  return t.key != null && name !== t.key && t.key !== MCP_CHECKS_KEY && t.key !== MCP_OTHER_APPS_KEY && t.key !== MCP_UNKNOWN_APP_KEY ? <span title={t.key}>{name}</span> : name;
}
/** CIV-4222: every call, hosted and local together, per app and per tool (slowest on average first). */
/** CIV-4928: how many tools the scatter plot shows ("the top 10 or smth"); the rest are in the full list. */
const TOOLS_PLOTTED = 10;
/** The Analytics page's chart panel (STORY_CHART_PANEL with its padding). */
const TOOL_CHART_PANEL = `${STORY_CHART_PANEL} p-5 sm:p-8`;

function ToolScatter({ tools, columns }: { tools: McpCallTotal[]; columns: DataTableColumn<McpCallTotal>[] }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const top = [...tools].sort((a, b) => b.calls - a.calls).slice(0, TOOLS_PLOTTED);
  const rate = (t: McpCallTotal) => percentText(t.calls ? t.errors / t.calls : 0);
  return (
    // CIV-4927 (Ryan: "should this have some sort of background even remotely"): on the panel the Analytics page's charts sit on.
    <div className={TOOL_CHART_PANEL}>
      {/* CIV-4927 (Ryan: "This can be a text link beside this or smth too"; "all 30 tools could be better aligned"): the heading
          left and its link right on one baseline, at the heading's size, as the agency page's "See all" header sits. */}
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className={CARD_NOTE}>{CL.topTools(top.length)}</p>
        <ArrowLink as="button" tone="inline" size="xs" onClick={() => setOpen(true)}>{CL.allTools(tools.length)}</ArrowLink>
      </div>
      <ScatterPlot
        label={CL.topTools(top.length)}
        xTitle={CL.calls}
        yTitle={CL.average}
        formatX={v => countText(v)}
        formatY={v => CL.ms(v)}
        formatXEnd={v => CL.callsTick(countText(v))}
        yMin={0}
        labelDots
        xLog
        height={380}
        points={top.map(t => ({ key: t.key ?? '', label: t.key ?? '', x: t.calls, y: t.averageMs, sentence: CL.toolDot(t.calls, CL.ms(t.averageMs), rate(t)), note: TOOL_SUMMARIES[t.key ?? ''] }))}
      />
      {open && (
        <ExpandDialog title={CL.allTools(tools.length)} ariaLabel={CL.allTools(tools.length)} closeLabel={closeLabel(CL.allTools(tools.length))} onClose={close} width={EXPAND_DIALOG_WIDTH}>
          <div className="mt-4"><ScrollX><DataTable layout="page" columns={columns} rows={tools} rowKey={t => t.key ?? ''} caption={CL.tool} /></ScrollX></div>
        </ExpandDialog>
      )}
    </div>
  );
}

/** CIV-5502: `include`, the groups the page's Include menu picks (every group when not given). */
export function Calls({ include = MCP_INCLUDES }: { include?: readonly McpInclude[] }) {
  const [res, setRes] = useState<McpCallsResponse | null>(null);
  const [view, setView] = useState<'app' | 'version'>('app');
  useEffect(() => {
    fetch(`${MCP_TESTERS_API_URL}?calls=1`).then(r => r.json() as Promise<McpCallsResponse>).then(setRes).catch(() => setRes({ hosted: null, local: null }));
  }, []);
  if (res == null) return <p className={PARAGRAPH}>{T.loading}</p>;
  if (!res.hosted && !res.local) return <p className={PARAGRAPH}>{CL.unavailable}</p>;
  const groups = [...(res.hosted ?? []), ...(res.local ?? [])].filter(g => included(include, g.tags));
  const hostedNotSplit = (res.hosted ?? []).some(g => g.tags == null);
  if (!groups.length) return <p className={PARAGRAPH}>{CL.none}</p>;
  const rate = (t: McpCallTotal) => percentText(t.calls ? t.errors / t.calls : 0);
  // CIV-5501: the App and Version tabs share their figure columns; every figure sits at the page's one shared width.
  const totalColumns: DataTableColumn<McpCallTotal>[] = [
    { key: 'calls', header: CL.calls, cell: (t: McpCallTotal) => countText(t.calls) },
    { key: 'errors', header: CL.errors, cell: (t: McpCallTotal) => countText(t.errors) },
    { key: 'rate', header: CL.errorRate, cell: rate },
    { key: 'badInput', header: CL.badInput, cell: (t: McpCallTotal) => countText(t.badInput) },
  ].map(figureColumn);
  const appColumns: DataTableColumn<McpCallTotal>[] = [
    nameColumn({ key: 'app', header: CL.app, rowHeader: true, className: 'font-normal', cell: clientCell }),
    ...totalColumns,
  ];
  const versionColumns: DataTableColumn<McpCallTotal>[] = [
    nameColumn({ key: 'version', header: TT.version, rowHeader: true, className: 'font-normal', cell: t => t.key ?? CL.beforeVersion }),
    // CIV-5498: the build date beside each version, so two builds of one number read apart.
    figureColumn({ key: 'built', header: CL.buildDate, cell: (t: McpCallTotal) => (t.key && res?.builtOn?.[t.key] ? shortDate(res.builtOn[t.key]) ?? MISSING_VALUE : MISSING_VALUE) }),
    ...totalColumns,
  ];
  const toolColumns: DataTableColumn<McpCallTotal>[] = [
    nameColumn({ key: 'tool', header: CL.tool, rowHeader: true, className: 'font-normal', cell: t => t.key }),
    ...[
      { key: 'calls', header: CL.calls, cell: (t: McpCallTotal) => countText(t.calls) },
      { key: 'rate', header: CL.errorRate, cell: rate },
      { key: 'badInput', header: CL.badInput, cell: (t: McpCallTotal) => countText(t.badInput) },
      { key: 'average', header: CL.average, cell: (t: McpCallTotal) => CL.ms(t.averageMs) },
      { key: 'slowest', header: CL.slowest, cell: (t: McpCallTotal) => CL.ms(t.maxMs) },
    ].map(figureColumn),
  ];
  const byTool = callTotals(groups, 'tool').sort((a, b) => b.averageMs - a.averageMs);
  return (
    <>
      <p className={PARAGRAPH}>{CL.intro}</p>
      {!res.hosted && <p className={PARAGRAPH}>{CL.partial('hosted')}</p>}
      {!res.local && <p className={PARAGRAPH}>{CL.partial('local')}</p>}
      {hostedNotSplit && <p className={PARAGRAPH}>{C.include.notSplit}</p>}
      <Tabs label={CL.tabsLabel} value={view} onChange={setView} options={[['app', CL.tabs.app], ['version', CL.tabs.version]] as const} />
      <div className="mt-4"><ScrollX>
        {view === 'app' && <DataTable layout="page" columns={appColumns} rows={withOtherApps(callTotals(groups.map(g => ({ ...g, client: mcpClientKey(g.client) })), 'client'))} rowKey={t => t.key ?? ''} caption={CL.app} />}
        {view === 'version' && <DataTable layout="page" columns={versionColumns} rows={callTotals(groups, 'version')} rowKey={t => t.key ?? ''} caption={TT.version} />}
      </ScrollX></div>
      {/* CIV-4928 (Ryan: "a graph w the top 10 or smth in a scatter plot format then u can click to see the full list in a popup"):
          the most-used tools as dots, calls across and average time up; the full table opens in the shared dialog. */}
      <div className="mt-6"><ToolScatter tools={byTool} columns={toolColumns} /></div>
    </>
  );
}

export default function McpDocsPage() {
  const freshness = useMcpDataFreshness();
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  return (
    <McpPageLayout page={null} items={SECTIONS.filter(x => x.id === 'mcp-freshness')}>
      {/* CIV-4535 B: the server version beside the page title. */}
      <div className="flex flex-wrap items-baseline gap-x-4">
        <PageTitle>{C.title}</PageTitle>
        <span className="text-sm text-[var(--text-muted)]">{C.freshness.version(SERVER_VERSION)}</span>
      </div>
      <p className={PARAGRAPH}>{C.intro}</p>

      <Section id="mcp-freshness">
        <div className="mt-4"><ScrollX><DataTable layout="fill" columns={freshnessColumns(freshness)} rows={C.freshness.rows} rowKey={r => r.data} caption={C.contents.freshness} /></ScrollX></div>
      </Section>
    </McpPageLayout>
  );
}
