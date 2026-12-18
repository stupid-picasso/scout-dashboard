#!/usr/bin/env node
/**
 * test_squad_tiebreak.js - the PvP squad picks the same copies and members whatever order the roster is in, when scores tie exactly.
 *   Every squad sort (the copy pool and the candidate list in pvpTeamFor) ends with one stable key: species dex, then form, then roster idx.
 *   The roster is built with exact ties (two copies of one species with identical IVs, and several species with identical scores), then shuffled
 *   20 times with a seeded RNG. Each shuffle must give the same squad: same members, same copy per species, same order.
 *   The lower idx of a tied pair is the one kept (mimikyu-a before mimikyu-b).
 *   Pokemon scores are stubbed to one shared value (pvpAssess, pvpFormName, inBand), so only the tie-break decides.
 *   Methods are extracted from Scout Dashboard.dc.html (the same loader as test_pvp_team_quality.js).
 *     node scripts/test_squad_tiebreak.js            (SQUAD_SRC=<path> runs it against another copy of the page, e.g. origin/main)
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.SQUAD_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();

function method(name) {
  const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
const NAMES = ['keepRules', 'teamQualityRules', 'squadTypeShare', 'squadMoveCoverage', 'pvpTeamFor'];

// One shared score for every copy: exact ties in the pool sort and in the candidate sort.
function makeCtx(roster) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, roster, typeTable: {} }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster,
    needsAppraisal: () => false,
    isShadow: p => !!p.shadow,
    inBand: () => true,
    leagueBand: () => ({ floor: 0 }),
    pvpSimMu: () => null,
    pvpFormName: p => p.name,
    pvpAssess: () => ({ rank: 96, tier: 'S', tierRank: 0, tierScore: 50, movesOk: true, wanted: [] }),
    copyGradeFor: () => null,
    typesOf: p => { const i = m.speciesInfo(p.name, p.form); return i && i.types ? i.types.slice() : null; }
  });
  return ctx;
}

// Seeded RNG (mulberry32) and a Fisher-Yates shuffle that uses it.
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let x = s; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function shuffled(list, seed) { const a = list.slice(), r = rng(seed); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// A roster with exact ties: two Mimikyu copies with identical IVs and CP (idx mimikyu-a < mimikyu-b), and species with identical scores.
const copy = (name, idx, ivs, extra) => ({ idx, name, dex: m.resolveDexByName(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1495, quickMove: 'x', ...extra });
const ROSTER = [
  copy('Mimikyu', 'mimikyu-b', [15, 15, 15]),
  copy('Mimikyu', 'mimikyu-a', [15, 15, 15]),
  copy('Altaria', 'altaria-1', [15, 15, 15]),
  copy('Azumarill', 'azumarill-1', [15, 15, 15]),
  copy('Marowak', 'marowak-1', [15, 15, 15]),
  copy('Malamar', 'malamar-1', [15, 15, 15]),
  copy('Toxtricity', 'toxtricity-1', [15, 15, 15]),
  copy('Snorlax', 'snorlax-1', [15, 15, 15])
];

// What the squad is: members in order, and the copy each member stands for.
function squadOf(roster) {
  const ctx = makeCtx(roster);
  const team = ctx.pvpTeamFor('great', null, undefined);
  if (!team) return null;
  return team.members.map(c => ({ idx: c.p.idx, name: c.p.name }));
}

// ---- 1: the squad is the same for 20 seeded shuffles of the roster --------------------------------------------------------------------------
{
  t.ok('1 pvpTeamFor exists', typeof method('pvpTeamFor') === 'function');
  const base = squadOf(ROSTER);
  t.ok('1 the tied roster makes a squad', Array.isArray(base) && base.length === 3, base);
  const seen = new Set();
  let same = 0, first = null;
  for (let k = 1; k <= 20; k++) {
    const sq = squadOf(shuffled(ROSTER, 1000 + k));
    const key = JSON.stringify(sq);
    seen.add(key);
    if (first === null) first = key;
    if (key === first) same++;
  }
  t.ok('1 shuffles give one squad (20 of 20 identical)', seen.size === 1 && same === 20, { distinct: seen.size, same, squads: [...seen] });
  t.eq('1 the same squad as the unshuffled roster', first, JSON.stringify(base));
}

// ---- 2: a tied pair of copies keeps the lower idx, whatever the roster order ------------------------------------------------------------------
{
  const pick = roster => { const sq = squadOf(roster); return sq ? sq.filter(s => s.name === 'Mimikyu').map(s => s.idx) : null; };
  const runs = [];
  for (let k = 1; k <= 20; k++) runs.push(JSON.stringify(pick(shuffled(ROSTER, 2000 + k))));
  const pickedAll = [...new Set(runs)];
  t.ok('2 the Mimikyu copy is the same in all 20 shuffles', pickedAll.length === 1, pickedAll);
  t.eq('2 the kept Mimikyu is the lower idx (mimikyu-a)', pickedAll.length === 1 ? JSON.parse(pickedAll[0]) : null, ['mimikyu-a']);
}

// ---- 3: the candidate order is by dex when every score ties (the roster order cannot reach the result) -------------------------------------
{
  const ctx = makeCtx(shuffled(ROSTER, 3000));
  const sq = ctx.pvpTeamFor('great', null, undefined);
  const dexes = sq ? sq.members.map(c => c.p.dex) : null;
  const sorted = dexes ? [...dexes].sort((a, b) => a - b) : null;
  t.ok('3 squad members are listed in dex order when the scores tie', !!dexes && JSON.stringify(dexes) === JSON.stringify(sorted), dexes);
}

t.exit();
