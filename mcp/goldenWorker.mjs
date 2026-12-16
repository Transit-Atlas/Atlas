// Runs a golden file's calls through the local hosted Worker and compares each answer (CIV-1840). Usage: node mcp/goldenWorker.mjs <tester link> <golden.json>; steps in workers/atlas-mcp/README.md.
// CIV-5974: sends the check header (shared/mcpLinks.ts MCP_CHECK_HEADER; this plain-node script can't import it, so internalChecks-5974.test.ts checks the copy), so calls on an Internal link are logged as checks.
import { readFileSync } from 'node:fs';
const [,, link, golden] = process.argv;
const g = JSON.parse(readFileSync(golden, 'utf8'));
let same = 0, diff = [];
for (const [i, x] of g.entries()) {
  const [name, args] = x.call;
  const res = await (await fetch(link, { method: 'POST', headers: { 'x-atlas-check': '1' }, body: JSON.stringify({ jsonrpc: '2.0', id: i, method: 'tools/call', params: { name, arguments: { ...args, question: `golden ${i + 1}` } } }) })).json();
  const a = JSON.stringify(res.result), b = JSON.stringify(x.result);
  if (a === b) same++; else diff.push(`${i + 1} ${name} ${JSON.stringify(args).slice(0, 60)}`);
}
console.log('same', same, 'of', g.length, diff.length ? 'DIFF: ' + diff.join(' | ') : '');
