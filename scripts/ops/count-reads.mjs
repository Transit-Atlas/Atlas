/** The read counter is shared/count-reads.mjs, since pipeline/ may not import from scripts/. _tools/run-heavy.sh loads it from here, and
 * `node scripts/ops/count-reads.mjs [day]` prints a day's readers on this machine. */
export * from '../../shared/count-reads.mjs';
