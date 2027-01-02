#!/usr/bin/env node
// CIV-7623: the one check of every settled rule's Scope: line (and its Status: line, CIV-7396). scripts/__tests__/ruleScope-7185.test.ts runs it in Atlas's
// merge checks, and Atlas-Internal's own rule-scope workflow runs it on each push that
// touches a rules file, so a badly written line is caught where it was written.
//
//   node scripts/ops/ruleScopeCheck.mjs <Atlas-Internal checkout>      (plain node 24: it reads ruleScope.ts as it is)
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { ruleKey, rulesIn, scopeProblem } from './ruleScope.ts';
import { statusProblems } from './ruleStatus.ts';
import { decidedProblems } from './decidedBy.ts';

const DIR = 'docs/product/decisions';

/** "rules-<topic>.md:<line> <what is missing>" for each wrong rule, and how many rules were read. Titles are private: never named. */
export function ruleScopeProblems(internalDir) {
  const old = new Set(readFileSync(join(import.meta.dirname, 'rules-before-scope.txt'), 'utf8').split('\n').filter(l => l && !l.startsWith('#')));
  const dir = join(internalDir, DIR);
  const rules = readdirSync(dir).filter(f => /^rules-.+\.md$/.test(f)).flatMap(f => rulesIn(readFileSync(join(dir, f), 'utf8')).map(r => ({ f, r })));
  const problems = rules.filter(({ r }) => !old.has(ruleKey(r.title))).flatMap(({ f, r }) => {
    const p = scopeProblem(r);
    if (!p) return [];
    const at = r.lines.findIndex(l => /^\s*- Scope:/.test(l));
    return [`${f}:${r.line + Math.max(at, 0)} ${p}`];
  });
  return { read: rules.length, problems };
}

/** CIV-7396: "<file>:<line> <what is wrong>" for each Status: line written wrongly, and each new decision or rule without one. */
export function statusLineProblems(internalDir) {
  const dir = join(internalDir, DIR);
  return readdirSync(dir).filter(f => /^(rules-.+|\d{4}-\d\d)\.md$/.test(f)).flatMap(f => statusProblems(f, readFileSync(join(dir, f), 'utf8')));
}

/** CIV-7759: "<file>:<line> <what is wrong>" for each new decision that doesn't say who made it. */
export function decidedByProblems(internalDir) {
  const dir = join(internalDir, DIR);
  return readdirSync(dir).filter(f => /^\d{4}-\d\d\.md$/.test(f)).flatMap(f => decidedProblems(f, readFileSync(join(dir, f), 'utf8')));
}

if (ranDirectly(import.meta.url)) {
  const { read, problems } = ruleScopeProblems(resolve(process.argv[2] || '.'));
  // A folder or format change that hides the rules must not look like a pass.
  if (read <= 100) problems.push(`only ${read} rules found in ${DIR}: the check can't read them`);
  for (const p of problems) {
    const [, file, line, what] = /^(\S+\.md):(\d+) (.*)$/.exec(p) ?? [];
    console.log(file ? `::error file=${DIR}/${file},line=${line}::${file}, line ${line}: this rule ${what}` : `::error::${p}`);
  }
  const status = [...statusLineProblems(resolve(process.argv[2] || '.')), ...decidedByProblems(resolve(process.argv[2] || '.'))];
  for (const p of status) {
    const [, file, line, what] = /^(\S+\.md):(\d+) (.*)$/.exec(p);
    console.log(`::error file=${DIR}/${file},line=${line}::${file}, line ${line} ${what}`);
  }
  if (problems.length) {
    console.log('A rule needs, straight after What::  - Scope: <screens> · <agencies or routes> · <days and parts of the day> · not: <what it leaves out>');
  }
  if (problems.length || status.length) process.exit(1);
  console.log(`Every new rule's Scope:, Status: and Decided by: lines are right (${read} rules read).`);
}
