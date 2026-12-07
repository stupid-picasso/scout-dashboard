#!/usr/bin/env node
/**
 * test_pvp_type_strong.js - a stacked type is a real cost in the PvP squad ("Strong"): the team score is the average species score less the type penalty,
 * and it ranks squads right after moves ready (before shared PvPoke counters and answered threats).
 *   1. A slightly stronger stacked trio loses to a spread trio (Mimikyu + Clodsire + Marowak vs a close alternative).
 *   2. A gap bigger than the stack penalty still wins for the stacked trio.
 *   3. Moves ready still beats everything, and a score win beats the shared-counter count.
 *   4. Same inputs, same output; exact ties go to the first-listed copies.
 *   5. A 2.56x double weakness costs 1.5x a single one, and a type hitting all three costs more than one hitting two.
 * Runs methods extracted from Scout Dashboard.dc.html (TYPEQ_SRC runs it against another copy of the page, e.g. origin/main's) against pokemon-mechanics.js.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.TYPEQ_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
  return vctx.window.PokemonMechanics;
})();
const t = checker();

function method(name) {
  const re = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm');
  const mt = re.exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
const NAMES = ['keepRules', 'gradeLimits', 'gradeBaseFor', 'gradeStanding', '_gradeStandingRaw', 'pvpCapOf', 'atCap', 'pvpFormName', 'freshRank', '_freshRankRaw',
  'pvpAssess', '_pvpAssessRaw', 'moveKey', 'gradeMeets', 'pvpTeamFor', 'tmNeedNote', 'typeOf', 'typesOf', 'moveNotLearnable', 'needsEliteTM', '_needsEliteTMRaw',
  'copyGradeFor', 'copyGradeMeets', 'copyGradeText', 'teamQualityRules', 'squadTypeShare'];
function makeCtx(roster, extra) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, roster, typeTable: {} }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true,
    inBand: () => true, pvpSimMu: () => null, evoInfoFor: () => null, evalLevelOf: () => ({ level: null }), memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, evoChainNames: p => [p.name], megaEvolveInfoFor: () => null, leagueBand: () => ({ floor: 0 })
  }, extra || {});
  return ctx;
}
const dexOf = n => m.resolveDexByName(n);
const mon = (name, ivs, o) => ({ idx: name + ivs.join('/') + (o && o.tag || ''), name, dex: dexOf(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, ...o });
const rankOf = (name, ivs, lk) => m.rankPctForLeague(m.BASE_STATS[dexOf(name)], ivs, lk, false);
const bestIvs = (name, lk) => { let b = null; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = rankOf(name, [a, d, s], lk); if (!b || r > b.r) b = { ivs: [a, d, s], r }; } return b.ivs; };
const mk = n => { const ivs = bestIvs(n, 'great'); return mon(n, ivs, { cp: 1495, quickMove: 'x', great: { rankPct: rankOf(n, ivs, 'great'), evolvesTo: n }, ultra: { rankPct: rankOf(n, ivs, 'ultra'), evolvesTo: n }, little: { rankPct: rankOf(n, ivs, 'little'), evolvesTo: n } }); };
const typeEntry = name => ({ name, types: m.speciesInfo(name).types });

const probe = makeCtx([]);
const has = n => typeof probe[n] === 'function';
const Q = has('teamQualityRules') ? probe.teamQualityRules() : { sharedTypeTwo: 0, sharedTypeAll: 0, doubleWeakFactor: 1 };
const share = es => has('squadTypeShare') ? probe.squadTypeShare(es) : { groups: [], penalty: 0, line: '(missing)' };

// PvPoke data blanked, species scores and moves-ready set here, so only the rules under test decide.
const SCORES = {}, READY = new Set();
const mech = Object.create(m);
mech.pvpTierFor = name => SCORES[name] != null ? { score: SCORES[name], tier: 'S' } : null;
let MU = () => ({ counters: [], matchups: [] });
mech.pvpMatchupsFor = (...a) => MU(...a);
const build = roster => {
  const ctx = makeCtx(roster, { mechanics: mech });
  const raw = ctx.pvpAssess;
  ctx.pvpAssess = (p, k) => { const a = raw(p, k); return a && { ...a, movesOk: READY.has(p.name) }; };
  return ctx.pvpTeamFor('great');
};
const names = tm => tm ? tm.members.map(c => c.p.name).join(' + ') : null;
const sorted = tm => tm ? tm.members.map(c => c.p.name).sort().join(' + ') : null;
const set = o => { Object.keys(SCORES).forEach(k => delete SCORES[k]); Object.assign(SCORES, o); };

const MA = mk('Marowak'), CL = mk('Clodsire'), MI = mk('Mimikyu'), AZ = mk('Azumarill');
const STACK = 'Clodsire + Marowak + Mimikyu', SPREAD = 'Azumarill + Clodsire + Mimikyu';

t.eq('0 the penalties are the Strong values', [Q.sharedTypeTwo, Q.sharedTypeAll, Q.doubleWeakFactor], [4, 8, 1.5]);

// 1. a slightly stronger stacked trio loses
set({ Marowak: 94, Clodsire: 93, Mimikyu: 93, Azumarill: 91 });
t.eq('1 stacked trio ahead by 1 average point loses to the spread trio', sorted(build([MA, CL, MI, AZ])), SPREAD);
set({ Marowak: 92, Clodsire: 92, Mimikyu: 92, Azumarill: 90 });
t.eq('1 Mimikyu + Clodsire + Marowak loses to a non-stacked alternative of similar strength', sorted(build([MA, CL, MI, AZ])), SPREAD);
set({ Marowak: 96, Clodsire: 94, Mimikyu: 94, Azumarill: 90 });
t.eq('1 a 2-point average lead is still smaller than the two-type stack penalty (8)', sorted(build([MA, CL, MI, AZ])), SPREAD);

// 2. a bigger gap still wins
set({ Marowak: 98, Clodsire: 97, Mimikyu: 96, Azumarill: 60 });
t.eq('2 a lead bigger than the stack penalty keeps the stacked trio', sorted(build([MA, CL, MI, AZ])), STACK);
set({ Marowak: 92, Clodsire: 92, Mimikyu: 92, Azumarill: 92 });
const tied = build([MA, CL, MI, AZ]);
t.ok('2 control: equal species scores, the stacked trio is not picked', !!tied && sorted(tied) === SPREAD, names(tied));

// 3. moves ready beats the type penalty; the score beats the shared-counter count
set({ Marowak: 92, Clodsire: 92, Mimikyu: 92, Azumarill: 92 });
READY.add('Marowak'); READY.add('Clodsire'); READY.add('Mimikyu');
t.eq('3 a stacked trio with every recommended move beats a spread trio missing one', sorted(build([MA, CL, MI, AZ])), STACK);
READY.clear();
set({ Marowak: 92, Clodsire: 92, Mimikyu: 92, Azumarill: 90 });
MU = (name) => ({ counters: /Azumarill|Clodsire/.test(String(name)) ? [{ id: 'x', rating: 100 }] : [], matchups: [] });   // Azumarill + Clodsire share a counter; the stacked trio shares none
const sc = build([MA, CL, MI, AZ]);
t.eq('3 a better team score beats fewer shared PvPoke counters', sorted(sc), SPREAD);
MU = () => ({ counters: [], matchups: [] });

// 4. deterministic
set({ Marowak: 92, Clodsire: 92, Mimikyu: 92, Azumarill: 90 });
const r1 = build([MA, CL, MI, AZ]), r2 = build([MA, CL, MI, AZ]);
t.eq('4 same inputs, same squad and order', [names(r1), r1 && r1.score, r1 && r1.teamScore], [names(r2), r2 && r2.score, r2 && r2.teamScore]);
t.ok('4 the squad carries its teamScore (rounded to 0.01)', !!r1 && typeof r1.teamScore === 'number' && Math.abs(r1.teamScore * 100 - Math.round(r1.teamScore * 100)) < 1e-9, r1 && r1.teamScore);
set({ Marowak: 92, Clodsire: 92, Mimikyu: 92, Azumarill: 92 });
const o1 = build([AZ, MA, CL, MI]), o2 = build([AZ, MA, CL, MI]);
t.eq('4 exact tie: stable across runs', names(o1), names(o2));

// 5. weights: Fighting is the only type that hits these Normal-based members, so each squad has exactly one shared type
const E = (name, types) => ({ name, types });
const two1 = share([E('a', ['Normal']), E('b', ['Normal'])]);                       // Fighting 1.6x on two
const dbl = share([E('a', ['Normal', 'Rock']), E('b', ['Dark', 'Normal'])]);        // Fighting 2.56x on both
const mix = share([E('a', ['Normal', 'Rock']), E('b', ['Normal'])]);                // Fighting 2.56x + 1.6x
const all3 = share([E('a', ['Normal']), E('b', ['Normal']), E('c', ['Normal'])]);   // Fighting 1.6x on all three
t.ok('5 fixtures: one shared type each', [two1, dbl, mix, all3].every(x => x.groups.length === 1 && x.groups[0].types.join() === 'Fighting'), [two1.line, dbl.line, mix.line, all3.line]);
t.eq('5 a plain 2-way stack costs the shared-by-two penalty (4)', two1.penalty, 4);
t.eq('5 a 2.56x double weakness costs 1.5x that (6)', [dbl.penalty, mix.penalty], [6, 6]);
t.ok('5 the double weakness factor is the multiplier', Math.abs(dbl.penalty - two1.penalty * Q.doubleWeakFactor) < 1e-9, dbl.penalty);
t.eq('5 a 3-way stack of the same type costs more than a 2-way one (8 vs 4)', [all3.penalty, all3.penalty > two1.penalty], [8, true]);

t.exit();
