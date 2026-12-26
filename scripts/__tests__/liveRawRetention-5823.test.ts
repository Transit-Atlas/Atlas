/**
 * CIV-5823: atlas-live keeps raw Live recordings LIVE_RAW_KEPT_DAYS (the delete rule is paused until the trip record has read
 * every kept day), and the lasting trip record under trips/ can never be deleted or overwritten.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIVE_ARCHIVE_KEPT_DAYS, LIVE_RAW_DELETE_RULE_ON, LIVE_RAW_KEPT_DAYS, LIVE_RAW_PREFIXES, LIVE_TRIP_RECORD_PREFIX, LIVE_TRIP_RECORD_WRITES } from '../../shared/rules/live';
import { LIVE_ARCHIVE_TRIP_FEEDS } from '../../shared/liveArchiveFeeds';
import { lifecycleMismatch, liveRawPrefixes, liveRawRule, wantedRules, type LifecycleRule } from '../ops/live-lifecycle';

const DAY = 86400;
const del = (id: string, prefix: string | undefined, days = LIVE_RAW_KEPT_DAYS, enabled = true): LifecycleRule =>
  ({ id, enabled, conditions: prefix === undefined ? undefined : { prefix }, deleteObjectsTransition: { condition: { type: 'Age', maxAge: days * DAY } } });

describe('raw Live retention is one value (CIV-5823)', () => {
  it('the report window stays within it', () => {
    expect(LIVE_ARCHIVE_KEPT_DAYS).toBeLessThanOrEqual(LIVE_RAW_KEPT_DAYS);
  });

  it('the raw prefixes are the recorder fixed ones plus each trip-update feed, and never the trip record', () => {
    const raw = liveRawPrefixes();
    for (const p of LIVE_RAW_PREFIXES) expect(raw).toContain(p);
    for (const f of LIVE_ARCHIVE_TRIP_FEEDS) expect(raw).toContain(`${f.slug}/`);
    expect(raw).not.toContain(LIVE_TRIP_RECORD_PREFIX);
    expect(LIVE_ARCHIVE_TRIP_FEEDS.map(f => `${f.slug}/`)).not.toContain(LIVE_TRIP_RECORD_PREFIX);
  });

  it('every rule the script sets names one raw prefix and the shared age', () => {
    const rules = wantedRules(true);
    expect(rules.map(r => r.conditions?.prefix).sort()).toEqual(liveRawPrefixes());
    for (const r of rules) expect(r.deleteObjectsTransition?.condition.maxAge).toBe(LIVE_RAW_KEPT_DAYS * DAY);
    expect(wantedRules(false)).toEqual([]);
    expect(liveRawRule('positions/').conditions?.prefix).toBe('positions/');
  });

  it('while the delete rule is paused, no rule may delete a raw prefix', () => {
    expect(LIVE_RAW_DELETE_RULE_ON).toBe(false);
    expect(lifecycleMismatch([], false)).toBeNull();
    expect(lifecycleMismatch([del('x', 'positions/')], false)).toMatch(/paused/);
    expect(lifecycleMismatch([del('x', 'ttc/', 30)], false)).toMatch(/paused/);
    expect(lifecycleMismatch([del('x', 'positions/', 60, false)], false)).toBeNull();
    expect(lifecycleMismatch([{ id: 'mp', enabled: true, abortMultipartUploadsTransition: { condition: { maxAge: 7 * DAY } } }], false)).toBeNull();
  });

  it('when the delete rule is on, exactly the raw prefixes are deleted at exactly the shared age', () => {
    expect(lifecycleMismatch(wantedRules(true), true)).toBeNull();
    expect(lifecycleMismatch(wantedRules(true).slice(1), true)).toMatch(/no rule deletes/);
    expect(lifecycleMismatch([...wantedRules(true).slice(1), del('short', wantedRules(true)[0].conditions!.prefix, LIVE_RAW_KEPT_DAYS - 1)], true)).toMatch(new RegExp(`${LIVE_RAW_KEPT_DAYS - 1}.*${LIVE_RAW_KEPT_DAYS}`));
    expect(lifecycleMismatch([...wantedRules(true), del('odd', 'other/')], true)).toMatch(/not a raw recording prefix/);
  });

  it('the check fails for any rule that could delete trips/, on or off', () => {
    for (const on of [true, false]) {
      const base = on ? wantedRules(true) : [];
      for (const prefix of [undefined, '', 't', 'tr', 'trips', 'trips/', 'trips/ttc/']) {
        expect(lifecycleMismatch([...base, del('bad', prefix)], on), `${prefix}`).toMatch(/trip record/);
      }
      expect(lifecycleMismatch([...base, del('off', '', 60, false)], on)).toBeNull();
    }
  });

  it('no recorder file states another retention, and the script builds its rules from the shared value', () => {
    const dir = 'workers/gtfs-rt-archiver';
    const files = [...readdirSync(dir).filter(f => f.endsWith('.toml')).map(f => `${dir}/${f}`), `${dir}/src/index.ts`, 'shared/liveArchiveDay.ts'];
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/\b60[- ]days?\b/);
    const lifecycle = readFileSync('scripts/ops/live-lifecycle.ts', 'utf8');
    expect(lifecycle).toContain('LIVE_RAW_KEPT_DAYS * DAY_SEC');
    expect(lifecycle).not.toMatch(/maxAge: \d/);
  });
});

describe('the trip record is written once and never changed (CIV-5823)', () => {
  const src = readFileSync('scripts/live/live-trip-record.ts', 'utf8');
  it('has one write, refusing an existing key, and no delete', () => {
    expect(src.match(/new PutObjectCommand\(/g)).toHaveLength(1);
    expect(src).toContain("IfNoneMatch: '*'");
    expect(src).not.toMatch(/DeleteObject/);
  });
  it('writes only while the shared switch is on, and the switch is paused until CIV-7262 times trip starts right', () => {
    expect(src).toMatch(/if \(!LIVE_TRIP_RECORD_WRITES\)/);
    expect(LIVE_TRIP_RECORD_WRITES).toBe(false);
  });
  it('lives under a prefix no raw rule names', () => {
    expect(LIVE_TRIP_RECORD_PREFIX).toBe('trips/');
    expect(readFileSync('shared/liveTripRecord.ts', 'utf8')).toContain('LIVE_TRIP_RECORD_PREFIX');
  });
});
