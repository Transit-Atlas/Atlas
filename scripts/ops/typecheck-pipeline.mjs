// Type-checks pipeline/ (tsconfig.pipeline.json) for CI (#719).
//
// SKIPPED_FILES filters out errors in files that still have known type errors (tsc cannot skip a
// file that other files import). It is empty: featureDedupe.ts, routeGrading.ts and
// transit-phase2.ts typecheck now (CIV-1004). Add an entry only with an issue number.
// pipeline/restore-active-feeds.ts is checked again since CIV-2989 (its r2 helpers exist now).
import { spawnSync } from 'node:child_process';

const SKIPPED_FILES = [];

const result = spawnSync('npx', ['tsc', '--noEmit', '-p', 'tsconfig.pipeline.json', '--pretty', 'false'], {
  encoding: 'utf8',
  shell: process.platform === 'win32',
});
if (result.error) throw result.error;

const output = `${result.stdout}${result.stderr}`;
const errors = output
  .split('\n')
  .filter(line => /error TS\d+/.test(line))
  .filter(line => !SKIPPED_FILES.some(file => line.startsWith(`${file}(`)));

if (errors.length > 0) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} pipeline type error(s).`);
  process.exit(1);
}
const skipped = output.split('\n').filter(line => /error TS\d+/.test(line)).length - errors.length;
// CIV-6658: a tsc that was killed, or that failed without naming a type error, checked nothing: never a pass.
if (result.signal || (result.status !== 0 && skipped === 0)) {
  if (output.trim()) console.error(output.trim());
  console.error(`pipeline typecheck did not finish: tsc ${result.signal ? `was stopped by ${result.signal}` : `exited ${result.status}`} without a type error.`);
  process.exit(1);
}
console.log(`pipeline typecheck passed${skipped ? ` (${skipped} known error(s) in ${SKIPPED_FILES.length} skipped files, #719)` : ''}`);
