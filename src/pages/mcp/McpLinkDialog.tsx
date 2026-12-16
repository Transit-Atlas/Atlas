import { useState } from 'react';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { localDayText, shortDate } from '../../../shared/dateText';
import { countText, percentText } from '../../../shared/numberText';
import { MCP_TESTERS_API_URL, MCP_DAILY_CALL_CAP_DEFAULT, type McpTester, type McpUsageResponse } from '../../../shared/mcpTesters';
import { linkAppShares } from '../../../shared/mcpTestTally';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { MCP_DATA_KINDS, MCP_LINK_KIND_KEPT, MCP_ROW_CITY_MAX, type McpDataKind, type McpLinkChange, type McpLinkKind } from '../../../shared/mcpLinks';
import FigureTile, { FigureGrid } from '../../components/ui/FigureTile';
import PillGroup from '../../components/ui/PillGroup';
import CodeBlock from '../../components/ui/CodeBlock';
import Pill from '../../components/ui/Pill';
import Toggle from '../../components/ui/Toggle';
import { CardDivider, CardSectionLabel } from '../../components/Interval/cardUi';
import { CARD_NOTE, CARD_NOTICE, FORM_FIELD } from '../../styles';
import { useFetchJson } from '../../hooks/useFetchJson';
import { useSaveState } from '../../hooks/useSaveState';
import { changeLink } from '../mcpLinkChange';
import { ACTION_PILL, KIND_OPTIONS, clientName, kindOf } from './mcpShared';

/** CIV-5532: the MCP link dialog's Permissions tab (its figures, sparklines and settings), split out of McpDocsPage. */

const T = C.testers;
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

/**
 * CIV-4222, CIV-4237 (Ryan, 2026-12-05: "I don't think any links should be hardcoded right"): a link's own settings, kept
 * on its record: its kind (how long its calls are kept) and its daily cap (blank: the shared one).
 */
function LinkSettings({ tester, onSaved }: { tester: McpTester; onSaved: () => void }) {
  const S = T.settings;
  const [kind, setKind] = useState<McpLinkKind>(kindOf(tester));
  const [cap, setCap] = useState(tester.daily_cap ? String(tester.daily_cap) : '');
  const { busy, failed, run } = useSaveState();
  const capValue = cap.trim() ? Number(cap) : null;
  const capOk = capValue === null || (Number.isInteger(capValue) && capValue > 0);
  // CIV-5323: Automated saves as soon as it is switched, like a setting, not with the cap's Save.
  const [automated, setAutomated] = useState(tester.automated === true);
  const saveAutomated = async (next: boolean) => {
    setAutomated(next);
    const r = await run(() => changeLink({ action: 'settings', name: tester.name, automated: next }));
    if (!r.ok) setAutomated(!next);
    if (r.ok) onSaved();
  };
  const save = async () => {
    const r = await run(() => changeLink({ action: 'settings', name: tester.name, kind, dailyCap: capValue }));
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
          <Pill {...ACTION_PILL} submit disabled={busy || !capOk}>{S.save}</Pill>
          {failed && <span className={CARD_NOTICE} role="alert">{S.failed}</span>}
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
 * Questions and Calls over the last 7 days, two shared figure tiles side by side at the top of its dialog.
 */
function LinkUsage({ name }: { name: string }) {
  const usage = useFetchJson(`${MCP_TESTERS_API_URL}?usage=1&name=${encodeURIComponent(name)}`, d => d as McpUsageResponse).data;
  if (!usage?.available) return null;
  const L = T.linkUsage;
  const tile = (label: string, key: 'questions' | 'calls') => {
    const days = usage.days.map(d => ({ date: d.date, value: d[key] }));
    const total = days.reduce((n, d) => n + d.value, 0);
    const latest = days.length ? days[days.length - 1].value : 0;
    return (
      <FigureTile key={label} name={label} value={countText(total)} note={L.latest(latest)}
        sparkline={{ days, dayText: d => L.day(shortDate(d.date) ?? d.date, d.value) }} />
    );
  };
  return (
    <>
      <p className={CARD_NOTICE}>{L.period}</p>
      <FigureGrid tiles={[tile(T.questions, 'questions'), tile(T.calls, 'calls')]} />
      {!usage.complete && <p className={`mt-1 ${CARD_NOTICE}`}>{L.partial}</p>}
    </>
  );
}

/** CIV-4237: an Internal link's full link with the Copy button, or, where it wasn't kept, a box to paste it into. */
function FullLink({ tester, onSaved }: { tester: McpTester; onSaved: () => void }) {
  const F = T.fullLink;
  const [link, setLink] = useState('');
  const { busy, failed, run } = useSaveState();
  if (kindOf(tester) !== MCP_LINK_KIND_KEPT || tester.revoked_at) return null;
  if (tester.full_link) return <CardSection label={F.label}><CodeBlock text={tester.full_link} /></CardSection>;
  const keep = async () => {
    const r = await run(() => changeLink({ action: 'settings', name: tester.name, link: link.trim() }));
    if (r.ok) { setLink(''); onSaved(); }
  };
  return (
    <CardSection label={F.label}>
      <form className="flex max-w-xl flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void keep(); }}>
        <span className={`w-full ${CARD_NOTICE}`}>{F.missing}</span>
        <input type="password" autoComplete="off" value={link} onChange={e => setLink(e.target.value)} aria-label={F.label} className={FIELD} />
        <Pill {...ACTION_PILL} submit disabled={busy || !link.trim()}>{F.save}</Pill>
        {failed && <span className={CARD_NOTICE} role="alert">{F.failed}</span>}
      </form>
    </CardSection>
  );
}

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

/** CIV-4237: a link's rows (one city each, with the data kinds it opens), with Add row and Remove. */
function LinkRows({ tester, onSaved }: { tester: McpTester; onSaved: () => void }) {
  const R = T.rows;
  const [city, setCity] = useState('');
  const [kinds, setKinds] = useState<McpDataKind[]>([]);
  const { busy, failed, run: save } = useSaveState();
  const rows = tester.rows ?? [];
  const run = async (c: McpLinkChange) => {
    const r = await save(() => changeLink(c));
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
                <Pill {...ACTION_PILL} disabled={busy} onClick={() => void run({ action: 'removeRow', name: tester.name, id: r.id })}>{R.remove}</Pill>
              </li>
            ))}
          </ul>
        </>
      )}
      <form className="mt-3 flex flex-col items-start gap-3" onSubmit={e => { e.preventDefault(); void run({ action: 'addRow', name: tester.name, city: city.trim(), kinds }); }}>
        <RowFields city={city} onCity={setCity} kinds={kinds} onKinds={setKinds} />
        <div className="flex flex-wrap items-center gap-3">
          <Pill {...ACTION_PILL} submit disabled={busy || !city.trim() || !kinds.length}>{R.add}</Pill>
          {failed && <span className={CARD_NOTICE} role="alert">{R.failed}</span>}
        </div>
      </form>
    </CardSection>
  );
}

/** CIV-4237: a new name for a link; its past calls and rows move with it, and the link itself doesn't change. */
function RenameLink({ tester, onRenamed }: { tester: McpTester; onRenamed: (to: string) => void }) {
  const N = T.rename;
  const [to, setTo] = useState('');
  const { busy, failed, run } = useSaveState();
  const rename = async () => {
    const next = to.trim();
    if (!next || next === tester.name || !window.confirm(N.confirm(tester.name, next))) return;
    const r = await run(() => changeLink({ action: 'rename', name: tester.name, to: next }));
    if (r.ok) { setTo(''); onRenamed(next); }
  };
  return (
    <CardSection label={N.label}>
      <form className="flex flex-wrap items-center gap-3" onSubmit={e => { e.preventDefault(); void rename(); }}>
        <input type="text" value={to} onChange={e => setTo(e.target.value)} aria-label={N.label} maxLength={60} className={FORM_INPUT} />
        <Pill {...ACTION_PILL} submit disabled={busy || !to.trim()}>{N.button}</Pill>
        {failed && <span className={CARD_NOTICE} role="alert">{N.failed}</span>}
      </form>
    </CardSection>
  );
}

/** The link dialog's Permissions tab: its sparklines and figures, then each setting, then Stop link. */
export function LinkPermissions({ tester, stopping, onStop, onSaved, onRenamed }: { tester: McpTester; stopping: boolean; onStop: () => void; onSaved: () => void; onRenamed: (to: string) => void }) {
  return (
    <>
      <LinkUsage name={tester.name} />
      {/* CIV-5529: the app breakdown under the two tiles (CIV-5530's layout). */}
      <div className="mt-2"><LinkApps tester={tester} /></div>
      <div className="mt-4"><LinkFigures tester={tester} /></div>
      <FullLink tester={tester} onSaved={onSaved} />
      {/* CIV-5530 (Ryan picked 1: a narrower dialog): the settings in one column under the sparklines. */}
      <LinkSettings tester={tester} onSaved={onSaved} />
      <LinkRows tester={tester} onSaved={onSaved} />
      <RenameLink tester={tester} onRenamed={onRenamed} />
      {/* CIV-2944: Stop link sits in the tester's own view, not beside every row. */}
      {!tester.revoked_at && <CardSection><Pill {...ACTION_PILL} disabled={stopping} onClick={onStop}>{T.stop}</Pill></CardSection>}
    </>
  );
}
