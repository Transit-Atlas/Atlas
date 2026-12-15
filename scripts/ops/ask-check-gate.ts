/**
 * CIV-6029: merge-ready.sh's question for one branch: may it merge, and what does Linear say then?
 *
 *   tsx scripts/ops/ask-check-gate.ts <branch> <CIV-ID>
 *
 * Exit 0 prints one line per item for the merge report: "<CIV-ID>|ship|<why>" (Ready to Ship) or "<CIV-ID>|open|<what>"
 * (merged with a difference still open). Exit 1 prints what is missing. Reads only.
 */
import { pathToFileURL } from 'node:url';
import { recordComment, recordProblems, saysNotVisible, shownChanges, stillOpen } from './askCheck';
import { branchChange, builtOnChecked, readRecord } from './askCheckGit';
import { openStates } from './askCheckLinear';

export async function gate(branch: string, given: string): Promise<{ ok: boolean; lines: string[]; comments: string[] }> {
  const change = branchChange(branch, given);
  if (!change.files.length) return { ok: true, lines: [`${given}|ship|nothing in it shows on the site`], comments: [] };
  const why = saysNotVisible(change.messages);
  const shown = shownChanges(change.diff);
  if (why && !shown.length) return { ok: true, lines: change.items.map(i => `${i}|ship|nothing visible changed: ${why}`), comments: [] };
  const records = change.items.map(item => ({ item, record: readRecord(item) }));
  const isOpen = await openStates(records.flatMap(r => r.record ? [r.record] : []));
  const missing = records.flatMap(({ item, record }) => record
    ? recordProblems(record, item !== given && builtOnChecked(branch, item, record.commit) ? record.patch : change.patch, isOpen).map(p => `${item}: ${p}`)
    : [`${item}: no check record. Run: npm run ask-check -- ${item} ${branch}`]);
  if (missing.length) {
    const hint = why
      ? `The branch says nothing visible changed, but these did: ${shown.slice(0, 5).map(s => `"${s.slice(0, 60)}"`).join(', ')}${shown.length > 5 ? ` and ${shown.length - 5} more` : ''}.`
      : shown.length ? '' : 'No words, tags or styles changed. If nothing on screen does either, say so in a commit: "Visible: no - <why>".';
    return { ok: false, lines: [...missing, ...(hint ? [hint] : [])], comments: [] };
  }
  return {
    ok: true,
    lines: records.map(({ item, record }) => { const open = stillOpen(record!); return open.length ? `${item}|open|${open.join('; ')}` : `${item}|ship|check passed`; }),
    comments: records.map(({ item, record }) => `${item}\n${recordComment(record!)}`),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [branch, item] = process.argv.slice(2);
  try {
    const r = await gate(branch, item);
    console.log(r.lines.join('\n'));
    if (r.comments.length) console.error(`Post on Linear:\n${r.comments.join('\n\n')}`);
    process.exit(r.ok ? 0 : 1);
  } catch (error) {
    console.log(`The check couldn't run: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
    process.exit(1);
  }
}
