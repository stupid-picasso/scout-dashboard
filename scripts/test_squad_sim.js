#!/usr/bin/env node
/**
 * test_squad_sim.js - in Great and Ultra the simulated 1v1 matchups help pick the squad and the threat list (pvpSimRows, pvpSimCover, pvpSimThreats).
 *   Methods are extracted from Scout Dashboard.dc.html (the loader of test_squad_tiebreak.js).
 *     node scripts/test_squad_sim.js            (SQUAD_SRC=<path> runs it against another copy of the page, e.g. origin/main)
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
const NAMES = ['keepRules', 'teamQualityRules', 'squadTypeShare', 'squadMoveCoverage', 'pvpTeamFor', 'pvpSimRows', 'pvpSimCover', 'pvpSimThreats', 'pvpSimMu', 'pvpIdealSquad'];
const SPECIES = ['Mimikyu', 'Altaria', 'Azumarill', 'Marowak', 'Malamar', 'Snorlax'];
function makeCtx(extra, mech) {
  const ctx = { mechanics: mech || m, state: { pvpMaxLevel: 50 }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  const roster = SPECIES.map(name => ({ idx: name, name, dex: m.resolveDexByName(name), cp: 1495, quickMove: 'x' }));
  return Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: () => false, isShadow: () => false, inBand: () => true, leagueBand: () => ({ floor: 0 }),
    pvpFormName: p => p.name, copyGradeFor: () => null, typesOf: () => [], squadTypeShare: () => ({ penalty: 0, line: '' }), squadMoveCoverage: () => ({ penalty: 0, line: '' }),
    pvpAssess: () => ({ rank: 96, tier: 'S', tierRank: 0, tierScore: 50, movesOk: true, wanted: [] }), pvpSimMu: () => null
  }, extra || {});
}
const names = team => team ? team.members.map(c => c.p ? c.p.name : c.name).sort() : null;
const N = m.pvpSimPool('great').slice(0, 60).length;
// Each of the three GOOD species beats its own third of the pool and is even elsewhere; the others are even everywhere. Only that trio wins them all.
// Inverted, the other three are the ones that do.
const GOOD = ['Mimikyu', 'Altaria', 'Azumarill'];
const OTHER = SPECIES.filter(s => !GOOD.includes(s));
const rowsBy = invert => c => { const i = (invert ? OTHER : GOOD).indexOf(c.p.name); return Array.from({ length: N }, (_, o) => (i >= 0 && o % 3 === i ? 700 : 450)); };
{
  const a = names(makeCtx({ pvpSimRows: rowsBy(false) }).pvpTeamFor('great'));
  const b = names(makeCtx({ pvpSimRows: rowsBy(true) }).pvpTeamFor('great'));
  t.eq('1 the simulated matchups pick the squad', a, [...GOOD].sort());
  t.eq('1 inverting the ratings changes the team', b, [...OTHER].sort());
}
{
  const none = names(makeCtx({ pvpSimRows: () => null }).pvpTeamFor('great'));
  const one = names(makeCtx({ pvpSimRows: c => c.p.name === 'Marowak' ? null : rowsBy(false)(c) }).pvpTeamFor('great'));
  t.eq('2 one candidate without rows leaves the term out for all teams', one, none);
  const cup = makeCtx({ pvpSimRows: rowsBy(false) }).pvpTeamFor('great', () => true);
  t.ok('2 a cup (eligibility rule) has no simulator term and no simulated threat list', !!cup && !cup.rows && !cup.beatTwo, cup && names(cup));
}
{
  const ctx = makeCtx();
  const rows = [[600, 100, 100, 390], [400, 399, 200, 399], [400, 800, 399, 400]];
  const w = i => 1 / Math.sqrt(i + 1), all = w(0) + w(1) + w(2) + w(3);
  t.ok('3 cover: +1 where one wins, -1 where two are under 400', !!ctx.pvpSimCover && Math.abs(ctx.pvpSimCover(rows) - (w(0) + (w(1) - w(1)) - w(2) - w(3)) / all) < 1e-9);
  const two = ctx.pvpSimThreats ? ctx.pvpSimThreats(rows, ['a', 'b', 'c', 'd']) : [];
  t.eq('3 threats: two or more under 400, most dangerous first, with the best answer', two.map(x => [x.id, x.rating, x.who]), [['c', 399, 2], ['d', 400, 2], ['b', 800, 2]]);
  const team = makeCtx({ pvpSimRows: rowsBy(false) }).pvpTeamFor('great');
  t.ok('3 the squad carries the pool size and its threats', team.poolSize === N && Array.isArray(team.beatTwo) && team.beatTwo.length === 0, team.beatTwo);
}
{
  // The real simulator: one rating per pool opponent, and a copy that still has to evolve is rated on the recommended moves, not its own.
  const seen = [];
  const spy = Object.assign({}, m, { pvpSimFighterFor: (...a) => { const f = m.pvpSimFighterFor(...a); if (f) seen.push(f.fast); return f; } });
  const p = { idx: 'swablu', name: 'Swablu', dex: m.resolveDexByName('Swablu'), quickMove: 'Peck', chargeMove: 'Aerial Ace' };
  const ctx = makeCtx({ pvpSimMu: method('pvpSimMu'), pvpFormName: () => 'Altaria', gradeBaseFor: () => m.BASE_STATS[334], ivsOf: () => [0, 15, 15], isShadow: () => false }, spy);
  if (ctx.pvpSimMu) ctx.pvpSimMu = ctx.pvpSimMu.bind(ctx);
  const rows = ctx.pvpSimRows ? ctx.pvpSimRows({ p, evolves: true }, 'great') : null;
  t.ok('4 one rating per pool opponent', !!rows && rows.length === N && rows.every(Number.isFinite), rows && rows.length);
  const rec = m.pvpMovesetFor('Altaria', false, 'great');
  t.ok('4 an evolving copy uses the recommended moves', seen.length === 1 && seen[0] === m.pvpSimFighterFor(m.BASE_STATS[334], [0, 15, 15], 'great', false, [], rec.fastId || rec.fast, rec.charged).fast, seen.length);
  t.eq('4 a Mega copy is not simulated', ctx.pvpSimRows ? ctx.pvpSimRows({ p: { ...p, megaOf: p } }, 'great') : 'no method', null);
}
{
  // Ideal 3 uses the same term: species ratings come from the pool's own fighters.
  const ids = m.pvpSimPool('great').slice(0, 6).map(f => f.id);
  const good = ids.slice(3), rest = ids.slice(0, 3), pool = m.pvpSimPool('great').slice(0, 60);
  const ideal = invert => {
    const set = invert ? rest : good;
    const spy = Object.assign({}, m, { pvpSimulate: (a, o) => { const i = set.indexOf(a.id); return { rating: i >= 0 && pool.findIndex(x => x.id === o.id) % 3 === i ? 700 : 450 }; }, pvpMatchupsFor: () => ({ counters: [], matchups: [] }) });
    const ctx = makeCtx({ memoDeps: () => [], sameDeps: () => false, leagueTopSpecies: () => ids.map(id => ({ id, name: id, tier: 'S', score: 90 })) }, spy);
    const r = ctx.pvpIdealSquad('great', null, null, 1500);
    return r && r.members.map(c => c.id).sort();
  };
  t.eq('5 Ideal 3 follows the matchups', ideal(false), [...good].sort());
  t.eq('5 and changes when they are inverted', ideal(true), [...rest].sort());
}
t.exit();
