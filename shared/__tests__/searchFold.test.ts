import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { routeTextMatchRank } from '../routeMatch';
import { compactRouteNumber, routeNumberSpellings, searchFinds, searchFold } from '../searchFold';

describe('the one fold behind every search box (CIV-6193, CIV-6120)', () => {
  it('ignores accents, joined letters, hyphens, apostrophe style and extra spaces', () => {
    expect(['Société', 'Saint-Jérôme', 'Sacré-Cœur', 'Grønland', ' L’Église  Sud ', '50-U'].map(searchFold))
      .toEqual(['societe', 'saint jerome', 'sacre coeur', 'gronland', "l'eglise sud", '50 u']);
  });
  it('finds either spelling, and typing only a separator finds nothing', () => {
    expect([searchFinds('societe', ['Société de transport']), searchFinds('Société', ['Societe']), searchFinds('  ', ['TTC']), searchFinds(' ttc', ['TTC']), searchFinds('-', ['Saint-Jean']), searchFinds('x', [null, 'TTC'])])
      .toEqual([true, true, true, true, false, false]);
  });
  it('closes up a letter in a route number, never two numbers', () => {
    expect(['50U', '50 U', '50-U'].map(compactRouteNumber)).toEqual(['50u', '50u', '50u']);
    expect(routeTextMatchRank({ shortName: '50 U', longName: null }, '50-U')).toBe(0);
    expect(routeTextMatchRank({ shortName: '1-2', longName: null }, '12')).toBe(8);
    expect(routeTextMatchRank({ shortName: '1-2', longName: null }, '1-2')).toBe(0);
  });
  it('the map looks for every way a number and letter are written, and for nothing else changed', () => {
    expect([routeNumberSpellings('50-U'), routeNumberSpellings('504'), routeNumberSpellings('1-2'), routeNumberSpellings('King')])
      .toEqual([['50-u', '50u', '50 u'], ['504'], ['1-2'], ['king']]);
  });
  it('no screen folds typed text its own way', () => {
    // Typed text only: a label's own `.text` compared with another label's isn't a search.
    const typed = String.raw`(^|[^.A-Za-z])([A-Za-z]*[qQ]uery|[A-Za-z]*[sS]earch|text|q)\.(trim\(\)\.)?toLowerCase\(\)`;
    const own = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' }).split('\n')
      .filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && existsSync(f))
      .flatMap(f => readFileSync(f, 'utf8').split('\n').flatMap((line, n) => (new RegExp(typed).test(line) ? [`${f}:${n + 1}`] : [])));
    expect(own).toEqual([]);
  });
});
