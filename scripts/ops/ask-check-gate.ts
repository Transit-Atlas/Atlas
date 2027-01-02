/**
 * CIV-6029: merge-ready.sh's question for one branch: may it merge, and what does Linear say then?
 *
 *   tsx scripts/ops/ask-check-gate.ts <branch> <CIV-ID>
 *
 * Exit 0 prints one line per item for the merge report: "<CIV-ID>|ship|<why>" (Ready to Ship) or "<CIV-ID>|open|<what>"
 * (merged with a difference still open). Exit 1 prints what is missing. Reads only. A branch that can change a figure gets a
 * warning on stderr and in its report line, and still merges: this check looks at the screen, not at the data.
 */
import { ranDirectly } from '../lib/ranDirectly';
import { FIGURES_WARNING, recordComment, branchNotVisible, shownChanges, stillOpen } from './askCheck';
import { branchChange, ownIsUmbrella, readRecord, unseenFigures } from './askCheckGit';
import { openStates } from './askCheckLinear';
import { checkProblems, readShort, shortComment } from './askCheckShort';

export async function gate(branch: string, given: string): Promise<{ ok: boolean; lines: string[]; comments: string[]; figures: string[] }> {
  const change = branchChange(branch, given);
  if (!change.files.length) return { ok: true, lines: [`${given}|ship|nothing in it shows on the site`], comments: [], figures: change.figures };
  const { why, unsaid, yes } = branchNotVisible(change.commits);
  const shown = shownChanges(change.diff);
  if (why && !shown.length) return { ok: true, lines: (change.items.length ? change.items : [given]).map(i => `${i}|ship|nothing visible changed: ${why}`), comments: [], figures: change.figures };
  // CIV-6388: a branch that names only umbrella items (Part of:) has no item of its own to check against.
  if (!change.items.length) return { ok: false, lines: [`${given}: every item this branch names is marked "Part of:". Name the part's own item in a commit subject (e.g. "CIV-1234: ...") and check that one.`], comments: [], figures: change.figures };
  const umbrella = ownIsUmbrella(branch, given, change);
  if (umbrella) return { ok: false, lines: [`${given}: ${umbrella}.`], comments: [], figures: change.figures };
  const records = change.items.map(item => ({ item, record: readRecord(item) }));
  const isOpen = await openStates(records.flatMap(r => [r.record, r.record && readShort(r.item)].filter(x => !!x)));
  const checks = records.map(({ item, record }) => ({ item, record, ...(record ? checkProblems(branch, item, given, record, change, isOpen) : { problems: [], short: null }) }));
  const missing = checks.flatMap(({ item, record, problems }) => record
    ? problems.map(p => `${item}: ${p}`)
    : [`${item}: no check record. Run: npm run ask-check -- ${item} ${branch}`]);
  if (missing.length) {
    const hint = why
      ? `The branch says nothing visible changed, but these did: ${shown.slice(0, 5).map(s => `"${s.slice(0, 60)}"`).join(', ')}${shown.length > 5 ? ` and ${shown.length - 5} more` : ''}.`
      : shown.length ? '' : yes.length ? `${yes.slice(0, 5).join(', ')} ${yes.length === 1 ? 'says' : 'say'} "Visible: yes", so the branch needs its check.`
        : `No words, tags or styles changed. If nothing on screen does either, each commit that changes a site file says so: "Visible: no - <why>". Missing on ${unsaid.slice(0, 5).join(', ')}${unsaid.length > 5 ? ` and ${unsaid.length - 5} more` : ''}.`;
    return { ok: false, lines: [...missing, ...(hint ? [hint] : [])], comments: [], figures: change.figures };
  }
  // CIV-7905: only for the branch's own item. Another item's check stands on the commit it read.
  const unseen = checks.map(({ item, record, short }) => item === given ? unseenFigures(record!, branch, short) : '');
  return {
    ok: true,
    lines: checks.map(({ item, record, short }, i) => { const open = [...stillOpen(record!), ...(short ? stillOpen(short) : [])]; return open.length ? `${item}|open|${[...open, unseen[i]].filter(Boolean).join('; ')}` : `${item}|ship|${['check passed', unseen[i]].filter(Boolean).join('; ')}`; }),
    comments: checks.map(({ item, record, short }, i) => `${item}\n${recordComment(record!)}${short ? `\n${shortComment(short)}` : ''}${unseen[i] ? `\nFigure files ${unseen[i]}.` : ''}`),
    figures: change.figures,
  };
}

// CIV-7314: real paths, because through a linked folder the two differ, and saying nothing with exit 0 reads as a pass.
if (ranDirectly(import.meta.url)) {
  const [branch, item] = process.argv.slice(2);
  try {
    const r = await gate(branch, item);
    const warn = r.figures.length ? FIGURES_WARNING : '';
    if (warn) console.error(`${branch} (${item}): ${warn} (${r.figures.slice(0, 3).join(', ')}${r.figures.length > 3 ? ` and ${r.figures.length - 3} more` : ''})`);
    console.log(r.lines.map(l => r.ok && warn ? `${l}; ${warn}` : l).join('\n'));
    if (r.comments.length) console.error(`Post on Linear:\n${r.comments.join('\n\n')}`);
    process.exit(r.ok ? 0 : 1);
  } catch (error) {
    console.log(`The check couldn't run: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
    process.exit(1);
  }
}
