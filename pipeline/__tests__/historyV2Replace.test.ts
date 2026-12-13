import { describe, expect, it } from 'vitest';
import { assertReplacementApproved, checkFullReplacement, checkReplacement, checkRepickReplacement, checkRereadReplacement, checkWeekendOnlyAddition, mergeWeekendFields, replacementBackupKey } from '../historyV2Replace.js';

// CIV-1430: the approved-replacement check (history:upload --replace-approved).
describe('checkWeekendOnlyAddition (CIV-1430)', () => {
  it('the replacement check works on bytes: a reordered key is refused', () => {
    expect(checkWeekendOnlyAddition('{"routes":{"1":{"rep":{"h":1}}},"refDate":"x"}', '{"refDate":"x","routes":{"1":{"rep":{"h":1}}}}').ok).toBe(false);
  });

  it('the backup key is under its own prefix, by ticket, and differs for different old bodies', () => {
    const a = replacementBackupKey('CIV-1430', 'history-v2/mbta/20181202.json', 'a');
    expect(a).toMatch(/^history-v2-replaced\/CIV-1430\/mbta\/20181202\.[0-9a-f]{16}\.json$/);
    expect(replacementBackupKey('CIV-1430', 'history-v2/mbta/20181202.json', 'b')).not.toBe(a);
  });
});

// CIV-1430 option 1: the published file plus only the rebuilt weekend p / t / tp.
describe('mergeWeekendFields (CIV-1430)', () => {
  const pub = JSON.stringify({ version: 2, slug: 'mbta', periodKey: 'p', refDate: '20181129', routes: {
    1: { name: 'One', rep: { h: 12, p: { midday: 12 } }, sat: { h: 15 }, sun: { none: true } },
    7: { rep: { lim: true }, sat: { lim: true }, sun: { h: 60 } },
    9: { rep: { h: 20 } },
  }, refDateQuality: { holiday: false, reason: 'r' } });
  const rebuilt = {
    1: { name: 'One', rep: { h: 11, p: { midday: 11 }, tp: { midday: 8 } }, sat: { h: 15, p: { midday: 15 }, t: 9, tp: { midday: 9 } }, sun: { none: true } },
    7: { rep: { lim: true }, sat: { lim: true, p: { midday: 60 } }, sun: { h: 45, p: { midday: 45 } } },
    9: { rep: { h: 20 }, sat: { h: 30, p: { midday: 30 } } },
    NEW: { rep: { h: 5 }, sat: { h: 5, p: { midday: 5 } } },
  };
  it('weekday fields, names, top-level fields and route set stay exactly as published; only weekend p / t / tp are added', () => {
    const m = mergeWeekendFields(pub, rebuilt);
    const out = JSON.parse(m.body);
    const before = JSON.parse(pub);
    expect(Object.keys(out.routes)).toEqual(['1', '7', '9']);
    for (const k of Object.keys(before.routes)) expect(out.routes[k].rep).toEqual(before.routes[k].rep);
    expect(out.refDateQuality).toEqual(before.refDateQuality);
    expect(out.routes['1'].sat).toEqual({ h: 15, p: { midday: 15 }, t: 9, tp: { midday: 9 } });
    expect(out.routes['7'].sat).toEqual({ lim: true, p: { midday: 60 } });
    expect(out.routes['9'].sat).toBeUndefined();
    expect(checkWeekendOnlyAddition(pub, m.body)).toMatchObject({ ok: true });
  });
  it('a day whose rebuilt headline differs is left alone and reported', () => {
    const m = mergeWeekendFields(pub, rebuilt);
    expect(JSON.parse(m.body).routes['7'].sun).toEqual({ h: 60 });
    expect(m.skipped).toContainEqual({ route: '7', day: 'sun', reason: 'headline differs (published h:60, rebuilt h:45)' });
  });
  it('a conflict on any other field still refuses', () => {
    const m = mergeWeekendFields(pub, rebuilt);
    expect(checkWeekendOnlyAddition(pub, m.body.replace('"h":12', '"h":13')).ok).toBe(false);
    expect(checkWeekendOnlyAddition(pub, m.body.replace('"refDate":"20181129"', '"refDate":"20181130"')).ok).toBe(false);
  });
  it('refuses a published file that is not in compact form (its bytes could not be kept)', () => {
    expect(() => mergeWeekendFields(JSON.stringify(JSON.parse(pub), null, 2), rebuilt)).toThrow(/compact form/);
  });
});

// CIV-1430 (2026-11-14): Ryan chose the full redo, so the approval's mode is 'full'.
describe('checkFullReplacement (CIV-1430 full redo)', () => {
  const pub = JSON.stringify({ version: 2, slug: 'mbta', periodKey: 'p', refDate: '20181129', routes: { 1: { rep: { h: 12 } }, 9: { rep: { h: 20 } } }, refDateQuality: { holiday: false, reason: 'r' } });
  it('allows any route change while every top-level field stays byte-identical', () => {
    const next = pub.replace('"h":12', '"h":11').replace('"9":{"rep":{"h":20}}', '"9":{"rep":{"h":20},"sat":{"h":30,"p":{"midday":30}}},"NEW":{"rep":{"h":5}}');
    const c = checkFullReplacement(pub, next);
    expect(c.ok).toBe(true);
    expect(c.changes.map(x => x.path)).toEqual(expect.arrayContaining(['routes.1.rep.h', 'routes.9.sat', 'routes.NEW']));
    expect(checkReplacement('full', pub, next).ok).toBe(true);
    expect(checkReplacement('weekend', pub, next).ok).toBe(false);
  });
  it('refuses a changed reference date, quality record or period, and a reordered top level', () => {
    expect(checkFullReplacement(pub, pub.replace('"refDate":"20181129"', '"refDate":"20181130"'))).toMatchObject({ ok: false, reason: expect.stringContaining('refDate') });
    expect(checkFullReplacement(pub, pub.replace('"reason":"r"', '"reason":"s"')).ok).toBe(false);
    expect(checkFullReplacement(pub, pub.replace('"periodKey":"p"', '"periodKey":"q"')).ok).toBe(false);
    const o = JSON.parse(pub);
    const { refDateQuality, ...rest } = o;
    expect(checkFullReplacement(pub, JSON.stringify({ refDateQuality, ...rest })).ok).toBe(false);
  });
  it('CIV-1430 is approved for mbta in full mode, and no other agency', () => {
    expect(assertReplacementApproved('CIV-1430', 'mbta')).toBe('full');
    expect(() => assertReplacementApproved('CIV-1430', 'ttc')).toThrow();
  });
});

// CIV-1313: re-pick MBTA's published periods with the vote picker.
describe('checkRepickReplacement (CIV-1313)', () => {
  const pub = JSON.stringify({ version: 2, slug: 'mbta', periodKey: 'p', refDate: '20181129', routes: { 1: { rep: { h: 12 } } }, refDateQuality: { holiday: true, reason: 'r', repicked: { from: 'a', to: 'b' } } });
  const next = JSON.stringify({ version: 2, slug: 'mbta', periodKey: 'p', refDate: '20181204', routes: { 1: { rep: { h: 10 } }, 2: { rep: { h: 8 } } }, refDateQuality: { holiday: false, reason: 'week of 20181203 picked by vote', pickedBy: 'vote', weekStart: '20181203' } });
  it('allows a new refDate, refDateQuality and routes; the backup and approval are CIV-1313 for mbta only', () => {
    const c = checkReplacement('repick', pub, next);
    expect(c.ok).toBe(true);
    expect(c.changes.map(x => x.path)).toEqual(expect.arrayContaining(['refDate', 'routes.1.rep.h', 'routes.2']));
    expect(assertReplacementApproved('CIV-1313', 'mbta')).toBe('repick');
    expect(() => assertReplacementApproved('CIV-1313', 'ttc')).toThrow();
    expect(replacementBackupKey('CIV-1313', 'history-v2/mbta/20181202.json', pub)).toMatch(/^history-v2-replaced\/CIV-1313\/mbta\/20181202\.[0-9a-f]{16}\.json$/);
  });
  it('the old modes still refuse a changed reference date, and a re-pick refuses what the old modes allow', () => {
    expect(checkReplacement('full', pub, next).ok).toBe(false);
    expect(checkReplacement('weekend', pub, next).ok).toBe(false);
    expect(checkReplacement('repick', pub, pub).ok).toBe(false);
  });
  it('refuses a changed period, slug or extra top-level field, and a file not stamped as picked by vote', () => {
    expect(checkRepickReplacement(pub, next.replace('"periodKey":"p"', '"periodKey":"q"')).ok).toBe(false);
    expect(checkRepickReplacement(pub, next.replace('"slug":"mbta"', '"slug":"ttc"')).ok).toBe(false);
    expect(checkRepickReplacement(pub, next.replace('"version":2', '"version":2,"feedSha256":"x"')).ok).toBe(false);
    expect(checkRepickReplacement(pub, next.replace('"pickedBy":"vote"', '"pickedBy":"legacy"'))).toMatchObject({ ok: false, reason: expect.stringContaining('picked by vote') });
  });
});

describe('checkRereadReplacement (CIV-4374)', () => {
  const pub = JSON.stringify({ version: 2, slug: 'ttc', periodKey: 'p', refDate: '20181204', routes: { 1: { rep: { h: 12 } } }, refDateQuality: { holiday: false, reason: 'r', pickedBy: 'vote', weekStart: '20181203' }, feedSha256: 'abc' });
  const next = JSON.stringify({ version: 2, slug: 'ttc', periodKey: 'p', refDate: '20181204', routes: { 1: { rep: { h: 10 } }, 2: { rep: { h: 8 } } }, feedSha256: 'abc', refDateQuality: { holiday: false, reason: 'r', pickedBy: 'vote', weekStart: '20181203' }, reading: 'mainStretch' });
  it('accepts changed routes, the reading added and the rest identical in any order', () => {
    const c = checkReplacement('reread', pub, next);
    expect(c.ok).toBe(true);
    expect(c.changes.map(x => x.path)).toEqual(expect.arrayContaining(['routes.1.rep.h', 'routes.2']));
    expect(c.changes.some(x => x.path === 'reading')).toBe(false);
  });
  it('is approved by CIV-4374 for any agency, and no other ticket gets the mode', () => {
    expect(assertReplacementApproved('CIV-4374', 'ttc')).toBe('reread');
    expect(assertReplacementApproved('CIV-4374', 'mbta')).toBe('reread');
    expect(() => assertReplacementApproved('CIV-9999', 'ttc')).toThrow();
    expect(assertReplacementApproved('CIV-1430', 'mbta')).toBe('full');
  });
  it('refuses a file already re-read, a new body without the reading, and a changed top-level field', () => {
    expect(checkRereadReplacement(next, next)).toMatchObject({ ok: false, reason: expect.stringContaining('already') });
    expect(checkRereadReplacement(pub, pub)).toMatchObject({ ok: false, reason: expect.stringContaining('not stamped') });
    expect(checkRereadReplacement(pub, next.replace('"refDate":"20181204"', '"refDate":"20181211"')).ok).toBe(false);
    expect(checkRereadReplacement(pub, next.replace('"abc"', '"def"')).ok).toBe(false);
    expect(checkRereadReplacement(pub, next.replace('"periodKey":"p"', '"periodKey":"q"')).ok).toBe(false);
    expect(checkRereadReplacement(pub, next.replace('"mainStretch"', '"other"')).ok).toBe(false);
    expect(checkRereadReplacement(pub.replace('"version":2', '"version":2,"reading":"old"'), next).ok).toBe(false);
  });
  it('the other modes refuse a reading added', () => {
    expect(checkReplacement('full', pub, next).ok).toBe(false);
    expect(checkReplacement('repick', pub, next).ok).toBe(false);
  });
});
