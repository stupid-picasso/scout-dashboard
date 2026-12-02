#!/usr/bin/env node
/**
 * test_round5_evolve.js - round 5 evolve items, on the real method source of Scout Dashboard.dc.html:
 *   L1 a Little Cup keeper that is the only good copy of its Little slot is held from evolving (littleHeldIds), a second good copy releases it
 *   L2 the hold is on the queue row (note, candy still shown), the gated rows, and Evolve soon
 *   E1 evolving only pays when the evolved copy strictly beats the evolved copy already kept in that league (evolveBeatNote)
 *   E2 the row stays, takes a 40 point penalty and a "Does not beat your ..." note, and is left out of Evolve soon
 * USAGE: node scripts/test_round5_evolve.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();

function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state) {
  const ctx = { mechanics: m, state: state || {}, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) { if (NEW_FNS.includes(n)) return; throw new Error('no method ' + n); }   // a new helper missing = old source: the checks fail instead of crashing
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'evolvesToName'];
const LEAGUE_FNS = ['leagueIndexOf', 'leagueWinner', 'leagueCopyBeats', 'littleHeldIds', 'evolveBeatNote'];
const heldOf = (w, r) => typeof w.littleHeldIds === 'function' ? [...w.littleHeldIds(r, w.keepContext())] : 'littleHeldIds missing';
const NEW_FNS = ['littleHeldIds', 'evolveBeatNote'];
let nextIdx = 1;
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const mon = (name, o) => ({ idx: nextIdx++, name, form: '', ivAvg: 95, cp: 1000, ...o });

// A roster with a stubbed league view: p.good is what goodLeagues would say, p.chain the evolution line (lower-cased names are matched).
function world(roster, extra) {
  const kc = { roster, typeBest: {} };
  const heldLittleEvent = new Set();
  const w = make([...EVO_FNS, ...LEAGUE_FNS, 'evolveQueue', 'evolveGatedRows', 'buildOptimizePlan', 'keepRules'], {
    candyStockFor: () => ({ candy: 999, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => roster, keepContext: () => kc,
    keepReasons: () => ['kept'], eventHeldIds: () => heldLittleEvent, bestRank: () => 0, littleCupRisk: () => false,
    goodLeagues: p => p.good || [], evoChainNames: p => p.chain || [p.name], littleCupEligible: p => !p.noLittle,
    evolveValueOf: p => ({ value: p.score || 50, iv: 0, bonus: 0, measured: false, why: '' }), transferSafePool: () => [], hasRaidRole: () => false,
  }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
  Object.assign(w, extra || {});
  return w;
}
const HOLD = 'Only Little Cup keeper. Catch or keep a second copy first.';

// ---- L: Little Cup hold -----------------------------------------------------------------------------------------------
guarded('L', function little() {
  const little = (o) => mon('Pidgey', { good: [{ lk: 'little', rank: 96, to: 'pidgey' }], ...o });
  const only = little({}), roster1 = [only];
  const w1 = world(roster1);
  t.eq('L1 the only good Little copy is held', heldOf(w1, roster1), [only.idx]);
  const a = little({ ivAvg: 95 }), b = little({ ivAvg: 90 }), roster2 = [a, b];
  const w2 = world(roster2);
  t.eq('L1 a second good copy releases the hold', heldOf(w2, roster2), []);
  const other = mon('Pidgey', { good: [{ lk: 'great', rank: 95, to: 'pidgeot' }] });
  const roster3 = [only, other], w3 = world(roster3);
  t.eq('L1 a copy that is only good in Great does not release it', heldOf(w3, roster3), [only.idx]);
  const sh = little({ shadow: true }), roster4 = [only, sh], w4 = world(roster4, { isShadow: p => !!p.shadow });
  t.eq('L1 a shadow copy is a different slot: both held', [].concat(heldOf(w4, roster4)).sort(), [only.idx, sh.idx].sort());
  const nl = little({ noLittle: true }), roster5 = [nl], w5 = world(roster5);
  t.eq('L1 a Pokemon that is not Little eligible is not held', heldOf(w5, roster5), []);
  const done = mon('Pidgeot', { good: [{ lk: 'little', rank: 96, to: 'pidgeot' }] }), roster6 = [done], w6 = world(roster6);
  t.eq('L1 a fully evolved Pokemon is not held', heldOf(w6, roster6), []);

  const rows = w1.evolveQueue();
  t.eq('L2 the held copy stays in the queue with the note', [rows.length, rows[0].littleHold], [1, true]);
  t.ok('L2 candy and cost stay shown', rows[0].evo.need != null && rows[0].fundable === true, rows[0].evo);
  t.eq('L2 Evolve soon leaves it out', w1.buildOptimizePlan(roster1).evolveSoon.map(p => p.idx), []);
  t.eq('L2 with a second good copy both are in Evolve soon', w2.buildOptimizePlan(roster2).evolveSoon.map(p => p.idx).sort(), [a.idx, b.idx].sort());
  t.eq('L2 the released queue rows are not held', w2.evolveQueue().map(r => !!r.littleHold), [false, false]);
  // a gated row (Hisuian Sliggoo needs a lure) carries the hold too
  const sl = mon('Sliggoo', { form: 'Hisuian', good: [{ lk: 'little', rank: 96, to: 'sliggoo' }] }), rg = [sl], wg = world(rg);
  const g = wg.evolveGatedRows();
  t.eq('L2 a gated row carries the hold', g.map(r => r.littleHold), [true]);
  // the held note is rendered in the dashboard row
  t.ok('L2 the row note text is in the source', SRC.includes("'" + HOLD + "'"));
});

// ---- E: evolve only if it beats your keeper ----------------------------------------------------------------------------
guarded('E', function beat() {
  const chain = ['charmeleon', 'charizard'];
  const cand = rank => mon('Charmeleon', { chain, good: [{ lk: 'great', rank, to: 'charizard' }] });
  const keeper = rank => mon('Charizard', { good: [{ lk: 'great', rank, to: 'charizard' }], chain: ['charizard'] });
  const run = (c, extras) => { const roster = [c, ...extras], w = world(roster); return { w, roster, rows: w.evolveQueue(), plan: w.buildOptimizePlan(roster) }; };

  let c = cand(92), r = run(c, [keeper(95)]);
  t.eq('E1 lower than the kept evolved copy: noted with both ranks', r.rows[0].noBeat, 'Does not beat your Charizard (rank 92 vs 95)');
  t.eq('E2 the row stays visible', r.rows.length, 1);
  t.eq('E2 a 40 point penalty', world([c]).evolveQueue()[0].score - r.rows[0].score, 40);
  t.eq('E2 it is left out of Evolve soon', r.plan.evolveSoon.map(p => p.idx), []);

  c = cand(95); r = run(c, [keeper(95)]);
  t.eq('E1 an equal rank does not strictly beat it', r.rows[0].noBeat, 'Does not beat your Charizard (rank 95 vs 95)');

  c = cand(97); r = run(c, [keeper(95)]);
  t.eq('E1 a strictly higher rank is untouched', [r.rows[0].noBeat, r.plan.evolveSoon.map(p => p.idx)], [null, [c.idx]]);

  c = cand(92); r = run(c, []);
  t.eq('E1 an empty evolved slot changes nothing', [r.rows[0].noBeat, r.plan.evolveSoon.map(p => p.idx)], [null, [c.idx]]);

  c = cand(92); r = run(c, [mon('Charmeleon', { chain, good: [{ lk: 'great', rank: 99, to: 'charizard' }] })]);
  t.eq('E1 an unevolved better copy is not an evolved keeper', r.rows.map(x => x.noBeat).sort(), [null, null]);

  c = mon('Charmeleon', { chain, shadow: true, good: [{ lk: 'great', rank: 92, to: 'charizard' }] });
  const roster = [c, keeper(99)], w = world(roster, { isShadow: p => !!p.shadow });
  t.eq('E1 a shadow keeper is a different slot', w.evolveQueue()[0].noBeat, null);

  // fails in one league but the other slot is empty: still worth evolving
  c = mon('Charmeleon', { chain, good: [{ lk: 'great', rank: 92, to: 'charizard' }, { lk: 'ultra', rank: 96, to: 'charizard' }] });
  r = run(c, [mon('Charizard', { chain: ['charizard'], good: [{ lk: 'great', rank: 95, to: 'charizard' }] })]);
  t.eq('E1 it wins an empty Ultra slot, so it is not flagged', r.rows[0].noBeat, null);
  // fails in both leagues: both ranks are shown
  r = run(c, [mon('Charizard', { chain: ['charizard'], good: [{ lk: 'great', rank: 95, to: 'charizard' }, { lk: 'ultra', rank: 97, to: 'charizard' }] })]);
  t.eq('E1 beaten in both leagues: both noted', r.rows[0].noBeat, 'Does not beat your Charizard (rank 92 vs 95) · Does not beat your Charizard (rank 96 vs 97)');
  t.ok('E2 the row note text is in the source', SRC.includes("row.noBeat"));
});

t.exit();
