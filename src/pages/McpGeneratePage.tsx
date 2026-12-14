import { useEffect, useState } from 'react';
import McpPageLayout from './McpPageLayout';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import PillGroup from '../components/ui/PillGroup';
import Pill from '../components/ui/Pill';
import CodeBlock from '../components/ui/CodeBlock';
import Card from '../components/ui/Card';
import { CardDivider, CardSectionLabel } from '../components/Interval/cardUi';
import { CARD_NOTICE, FORM_FIELD, FORM_FIELD_NARROW, FORM_FIELD_WIDE } from '../styles';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MCP_DAILY_CAP_BY_KIND } from '../../shared/mcpTesters';
import Toggle from '../components/ui/Toggle';
import type { McpDataKind } from '../../shared/mcpLinks';
import { MCP_LINK_EXPIRY_CHOICES, MCP_LINK_EXPIRY_DAYS_DEFAULT, MCP_LINK_KIND_DEFAULT, MCP_LINK_KIND_KEPT, type McpLinkKind } from '../../shared/mcpLinks';
import { MCP_GENERATE_PATH } from '../../shared/rules/paths';
import { tabTitle } from '../../shared/pageNames';
import { changeLink } from './mcpLinkChange';
import { useSaveState } from '../hooks/useSaveState';
import { ACTION_PILL, KIND_OPTIONS } from './mcp/mcpShared';
import { RowFields } from './mcp/McpLinkDialog';

const GENERATE_ID = 'mcp-generate';
const T = C.testers;
const N = T.newLink;
/** CIV-4992: the expiry pills, by days ('never' for none). */
const EXPIRY_OPTIONS = MCP_LINK_EXPIRY_CHOICES.map(d => [d == null ? 'never' : String(d), N.expiryChoice(d)] as const);
const expiryKey = (d: number | null) => (d == null ? 'never' : String(d));

/** One labelled part of the form, as the route and agency cards lay theirs out: the shared label over its content. */
function Part({ label, children, first = false }: { label: string; children: React.ReactNode; first?: boolean }) {
  return (
    <>
      {!first && <CardDivider className="my-4" />}
      <section>
        <CardSectionLabel>{label}</CardSectionLabel>
        <div className="mt-2">{children}</div>
      </section>
    </>
  );
}

/**
 * CIV-4926 (Ryan: "the new link flow is fuckin ugly right now"; picked 2, its own page: "feel like 2 would be mcuh less ugly
 * and clunky etc"): making a link for the hosted server. A name, its kind and its calls a day, then Make link; the link shows
 * once with its copy button (an Internal link is also kept on its record). Local only, like the MCP page.
 */
export default function McpGeneratePage() {
  useEffect(() => { document.title = tabTitle(C.contents.generate); }, []);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<McpLinkKind>(MCP_LINK_KIND_DEFAULT);
  // CIV-5531: Calls a day follows the kind's default (MCP_DAILY_CAP_BY_KIND), refilled when the kind changes; any kind can take any value.
  const [capTyped, setCap] = useState<string | null>(null);
  const capDefault = MCP_DAILY_CAP_BY_KIND[kind];
  const cap = capTyped ?? (capDefault == null ? '' : String(capDefault));
  // CIV-5531 (Ryan: "is this missing any options too"): the dialog's Automated toggle and Extra access, set as the link is made.
  const [automated, setAutomated] = useState(false);
  const [city, setCity] = useState('');
  const [kinds, setKinds] = useState<McpDataKind[]>([]);
  // CIV-4992: the expiry follows the kind's default (30 days for External and Agency, none for Internal) until one is picked.
  const [expiry, setExpiry] = useState<string | null>(null);
  const expiryShown = expiry ?? expiryKey(MCP_LINK_EXPIRY_DAYS_DEFAULT[kind]);
  const { busy, run } = useSaveState();
  const [made, setMade] = useState<{ name: string; link: string; kept: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const capValue = cap.trim() === '' ? null : Math.max(0, Math.round(Number(cap)));
  const make = async () => {
    const who = name.trim();
    if (!who || (capValue != null && !Number.isFinite(capValue))) return;
    setError(null); setMade(null);
    const { r, after } = await run(async () => {
      const r = await changeLink({ action: 'make', name: who, kind, dailyCap: capValue, expiresDays: expiryShown === 'never' ? null : Number(expiryShown) });
      // The link is made first; Automated and the extra-access row then save on it, as the dialog saves them.
      const after = r.ok && r.link ? await Promise.all([
        automated ? changeLink({ action: 'settings', name: who, automated: true }) : { ok: true },
        city.trim() && kinds.length ? changeLink({ action: 'addRow', name: who, city: city.trim(), kinds }) : { ok: true },
      ]) : [];
      return { ok: r.ok, r, after };
    });
    if (r.ok && r.link) {
      setMade({ name: who, link: r.link, kept: kind === MCP_LINK_KIND_KEPT });
      setName(''); setKind(MCP_LINK_KIND_DEFAULT); setCap(null); setExpiry(null); setAutomated(false); setCity(''); setKinds([]);
      if (after.some(x => !x.ok)) setError(N.extrasFailed(who));
    } else setError(r.error || N.failed);
  };
  return (
    // Ryan: "sholdnt mcp have a back arrow not a front arrow forward": the MCP page is the parent (back), Tools and Connect its siblings.
    // The Generate page is as wide as the MCP page it belongs to (Ryan: "This is too narrow lol").
    <McpPageLayout page={MCP_GENERATE_PATH} items={[{ id: GENERATE_ID, label: C.contents.generate }]}>
      <PageTitle id={GENERATE_ID}>{C.contents.generate}</PageTitle>
      <Card as="form" tone="surface" padding="compact" className="mt-6" onSubmit={(e: React.FormEvent) => { e.preventDefault(); void make(); }}>
        <Part label={N.name} first>
          <input type="text" value={name} onChange={e => setName(e.target.value)} aria-label={N.name} maxLength={60} className={`${FORM_FIELD} ${FORM_FIELD_WIDE}`} autoFocus />
        </Part>
        <Part label={T.kind}>
          <PillGroup tone="outline" label={T.kind} value={kind} onChange={k => { setKind(k); setCap(null); }} options={KIND_OPTIONS} />
          <p className={`mt-2 ${CARD_NOTICE}`}>{T.kindKeeps(kind)}</p>
        </Part>
        <Part label={N.expires}>
          <PillGroup tone="outline" label={N.expires} value={expiryShown} onChange={setExpiry} options={EXPIRY_OPTIONS} />
        </Part>
        <Part label={T.automated}>
          <Toggle on={automated} label={T.automated} onToggle={() => setAutomated(a => !a)} />
        </Part>
        <Part label={T.rows.heading}>
          <div className="flex flex-col items-start gap-3"><RowFields city={city} onCity={setCity} kinds={kinds} onKinds={setKinds} /></div>
        </Part>
        <Part label={T.settings.dailyCap}>
          <input type="number" min={0} inputMode="numeric" value={cap} onChange={e => setCap(e.target.value)} aria-label={T.settings.dailyCap} className={`${FORM_FIELD} ${FORM_FIELD_NARROW}`} />
        </Part>
        <CardDivider className="my-4" />
        <Pill {...ACTION_PILL} submit disabled={busy || !name.trim()}>{N.make}</Pill>
        {error && <p className={`mt-3 ${CARD_NOTICE}`} role="alert">{error}</p>}
        {/* The new link, in the same card under the button, with the copy button. */}
        {made && (
          <section aria-live="polite">
            <CardDivider className="my-4" />
            <p className={PAGE_LEAD}>{made.kept ? N.kept(made.name) : N.shownOnce(made.name)}</p>
            <div className="mt-3"><CodeBlock text={made.link} /></div>
          </section>
        )}
      </Card>
    </McpPageLayout>
  );
}
