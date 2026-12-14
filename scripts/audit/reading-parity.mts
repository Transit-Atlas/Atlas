// CIV-3616: route card vs hour chart over whole release agency files (read-only). Usage:
//   tsx scripts/audit/reading-parity.mts <agency.json>...            print the disagreements and a count per agency
//   tsx scripts/audit/reading-parity.mts --fixture <out.json> <agency.json>...
//       also write the baseline test's fixture (gzipped JSON): the features (properties only), every day, of every route the
//       audit compares, so the test re-reads them all (CIV-3534 Phase 4). Pass a few large agencies, not the whole release.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { basename } from 'node:path';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import type { ShapeProperties } from '../../src/hooks/useIntervalStats';
import { cardChartDisagreements } from './readingParity';

const args = process.argv.slice(2);
const fixtureAt = args[0] === '--fixture' ? args[1] : null;
const inputs = fixtureAt ? args.slice(2) : args;
const fixture: Record<string, ShapeProperties[]> = {};
for (const file of inputs) {
  const slug = basename(file, '.json');
  const j = JSON.parse(readFileSync(file, 'utf8')) as { features: GeoJSON.Feature[] };
  normalizeRouteFilterFeatures(j.features as never);
  const props = j.features.map(f => f.properties as ShapeProperties);
  const checked = new Set<string>();
  const found = cardChartDisagreements(slug, props, checked);
  console.log(`${slug}: ${found.length} direction-periods where the chart differs from the card`);
  for (const d of found) console.log(`  ${d.key}: card ${d.card}, chart ${JSON.stringify(d.hours)}`);
  if (fixtureAt) {
    // CIV-3534 Phase 4: every route the audit compares (multi-branch), agreeing or not, so a new disagreement on any
    // day shows up as a key the baseline lacks; keeping only today's disagreeing routes leaves nothing to guard once fixed.
    fixture[slug] = props.filter(p => checked.has(String(p.routeId)));
  }
}
if (fixtureAt) writeFileSync(fixtureAt, gzipSync(JSON.stringify(fixture), { level: 9 }));
