/**
 * CIV-4412 (a): refreshes find-rule's copy of Ryan's answers in Linear comments. Started in the background by find-rule
 * when the copy is over a day old; `npx tsx scripts/ops/find-rule-linear.ts` runs it by hand. Prints only the line count.
 */
import { keychainKey, LINEAR_FILE, refreshLinearAnswers } from './findRuleLinear';

const key = keychainKey();
if (!key) { console.log('No Linear key in the keychain (atlas-find-rule-linear); the copy is left as it is.'); process.exit(0); }
const n = await refreshLinearAnswers(key);
console.log(`${n} answers written to ${LINEAR_FILE}`);
