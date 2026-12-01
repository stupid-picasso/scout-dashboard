#!/usr/bin/env node
/**
 * test_evolve_round4.js - the fourth evolve audit, on the real method source of Scout Dashboard.dc.html and pokemon-mechanics.js:
 *   R1 an evolution item is spent across the queue (1 Sinnoh Stone funds one Aipom, 20 Sweet Apples one Applin); no logged count stays unknown
 *   R2 a branch decided by unknown input (IVs, gender, a pick) has no target and is not ready, with a plain note: never a guess
 *   R3 only Hisuian Sliggoo needs the Rainy Lure
 *   R4 dustPlan pools candy by candy family (Charmander's evolve claim and Charmeleon's power-up share one pool)
 *   R5 Evolve soon follows the Evolve list's order
 * USAGE: node scripts/test_evolve_round4.js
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
    if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'evolvesToName'];
let nextIdx = 1;
const mon = (name, o) => ({ idx: nextIdx++, name, form: '', ...o });
const evoCtx = (candy, items) => make(EVO_FNS, { candyStockFor: () => ({ candy, xlCandy: null }), pvpFormName: p => p.name }, { evoTable: {}, evolutionItems: items || {}, completedIds: [] });
const queueOf = (roster, candy, items) => make([...EVO_FNS, 'evolveQueue'], {
  candyStockFor: () => ({ candy, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => roster, keepContext: () => ({}),
  keepReasons: () => ['kept'], eventHeldIds: () => new Set(), bestRank: () => 0, littleCupRisk: () => false,
  evolveValueOf: p => ({ value: p.score || 10, iv: 0, bonus: 0, measured: false, why: '' })
}, { evoTable: {}, evolutionItems: items || {}, completedIds: [] }).evolveQueue();

// ---- R1: items are spent -------------------------------------------------------------------------------------------
(function r1() {
  const aipoms = () => [mon('Aipom', { score: 30 }), mon('Aipom', { score: 20 }), mon('Aipom', { score: 10 })];
  const one = queueOf(aipoms(), 999, { sinnohStone: 1 });
  t.eq('R1 1 Sinnoh Stone and 3 Aipom: one row, funded', [one.length, one.map(r => r.fundable)], [1, [true]]);
  const two = queueOf(aipoms(), 999, { sinnohStone: 2 });
  t.eq('R1 2 stones fund two', two.length, 2);
  const none = queueOf(aipoms(), 999, { sinnohStone: 0 });
  t.eq('R1 0 stones: nothing is ready, so nothing in the queue', none.length, 0);
  const unk = queueOf(aipoms(), 999, {});
  t.eq('R1 no logged count: all three stay (unknown is not blocked)', unk.length, 3);
  t.ok('R1 and the row says the count is not logged', /not logged/.test(unk[0].itemNote || ''), unk[0].itemNote);
  const applin = () => [mon('Applin', { evoPick: 'Appletun', score: 20 }), mon('Applin', { evoPick: 'Appletun', score: 10 })];
  t.eq('R1 2 Applin with 20 Sweet Apples: one funded', queueOf(applin(), 999, { sweetApple: 20 }).map(r => r.fundable), [true]);
  t.eq('R1 2 Applin with 40 Sweet Apples: both funded', queueOf(applin(), 999, { sweetApple: 40 }).map(r => r.fundable), [true, true]);
  // the stock is global across candy families: Aipom and Yanma both take a Sinnoh Stone
  const mixed = queueOf([mon('Aipom', { score: 20 }), mon('Yanma', { score: 10 })], 999, { sinnohStone: 1 });
  t.eq('R1 one stone is shared across species: Aipom takes it, Yanma is item short', mixed.map(r => [r.p.name, r.fundable, !!r.itemShort]), [['Aipom', true, false], ['Yanma', false, true]]);
})();

// ---- R2: no guessing ------------------------------------------------------------------------------------------------
(function r2() {
  const ctx = evoCtx(999, { sinnohStone: 5, kingsRock: 5 });
  const info = (n, o) => ctx.evoInfoFor(mon(n, o));
  const meas = (a, d, s) => ({ ivMeasured: true, atkIV: a, defIV: d, staIV: s });
  let i = info('Tyrogue');
  t.eq('R2 unappraised Tyrogue: no target, not ready, appraise first', [i.to, i.ready, i.open], [null, null, 'appraise first, IVs decide the branch']);
  t.eq('R2 appraised Tyrogue (atk > def) is Hitmonlee and ready', [info('Tyrogue', meas(15, 5, 5)).to, info('Tyrogue', meas(15, 5, 5)).ready], ['Hitmonlee', true]);
  t.eq('R2 appraised Tyrogue (def > atk, equal)', [info('Tyrogue', meas(5, 15, 5)).to, info('Tyrogue', meas(7, 7, 5)).to], ['Hitmonchan', 'Hitmontop']);
  i = info('Burmy');
  t.eq('R2 Burmy with no gender: no target, gender unknown', [i.to, i.ready, i.open], [null, null, 'gender unknown']);
  t.eq('R2 Burmy male / female', [info('Burmy', { gender: 'Male' }).to, info('Burmy', { gender: 'Female' }).to], ['Mothim', 'Wormadam']);
  i = info('Eevee');
  t.eq('R2 Eevee with no pick: no target, pick a branch', [i.to, i.ready, i.open], [null, null, 'pick a branch']);
  t.eq('R2 Eevee with a pick keeps it', info('Eevee', { evoPick: 'Jolteon' }).to, 'Jolteon');
  t.eq('R2 Kirlia with no gender: gender unknown', [info('Kirlia').to, info('Kirlia').open], [null, 'gender unknown']);
  t.eq('R2 Kirlia female goes to Gardevoir; a male one has two open branches and is not guessed', [info('Kirlia', { gender: 'Female' }).to, info('Kirlia', { gender: 'Male' }).to, info('Kirlia', { gender: 'Male' }).open], ['Gardevoir', null, 'pick a branch']);
  t.eq('R2 Snorunt with no gender: gender unknown', [info('Snorunt').to, info('Snorunt').open], [null, 'gender unknown']);
  t.eq('R2 Wurmple (the game rolls it) is unchanged', [info('Wurmple').to != null, info('Wurmple').open], [true, undefined]);
  t.eq('R2 evolvesToName is null while the branch is open', ctx.evolvesToName(mon('Tyrogue')), null);
  t.eq('R2 an open row never funds or spends candy',
    queueOf([mon('Eevee', { score: 50 }), mon('Eevee', { evoPick: 'Jolteon', score: 10 })], 25).map(r => [r.evo.to, r.fundable]), [[null, null], ['Jolteon', true]]);
})();

// ---- R3: Sliggoo ------------------------------------------------------------------------------------------------------
(function r3() {
  const ctx = evoCtx(999);
  t.eq('R3 plain Sliggoo is ready, with no lure', [ctx.evoInfoFor(mon('Sliggoo')).req, ctx.evoInfoFor(mon('Sliggoo')).ready], [null, true]);
  t.eq('R3 Hisuian Sliggoo needs a Rainy Lure and is not ready', [ctx.evoInfoFor(mon('Sliggoo', { form: 'Hisuian' })).req, ctx.evoInfoFor(mon('Sliggoo', { form: 'Hisuian' })).ready], ['needs a Rainy Lure', false]);
  t.eq('R3 the generated block is form-qualified', [m.EVOLUTION_NEEDS['sliggoo'], m.EVOLUTION_NEEDS['sliggoo|hisuian']], [undefined, 'needs a Rainy Lure']);
})();

// ---- R4: dustPlan pools candy by family --------------------------------------------------------------------------------
(function r4() {
  const lvl = 20, ceiling = 22;
  const cost = m.powerUpCostBetween(lvl, ceiling, {});
  const evoRow = need => ({ p: { name: 'Charmander', idx: 'a' }, evo: { need } });
  const charmeleon = { idx: 'b', name: 'Charmeleon', form: '', dex: 5, lvlMin: lvl, atkIV: 15, defIV: 15, staIV: 15 };
  const run = rows => make(['dustPlan'], {
    effectiveRosterForMatch: () => [charmeleon], levelCeiling: () => ceiling, baseStatsOf: p => m.BASE_STATS[p.dex], ivsOf: p => [p.atkIV, p.defIV, p.staIV],
    isShadow: () => false, isPurified: () => false, candyStockFor: () => ({ candy: 25 + cost.candy - 1, xlCandy: null }), evolveQueue: () => rows, ensureCandyAiDecisions: () => {}
  }, { dustReserve: 0, stardustBalance: 10000000, completedIds: [], candyAiDecisions: {} }).dustPlan();
  t.ok('R4 the power-up costs candy (the check below means something)', cost.candy > 0, cost);
  t.eq('R4 Charmander\'s 25-candy claim leaves Charmeleon one candy short: not planned', run([evoRow(25)]).rows.length, 0);
  t.eq('R4 with no evolve claim the power-up is planned', run([]).rows.length, 1);
  t.eq('R4 the family claim is the best row (first), not the last and lowest', run([evoRow(25), evoRow(5)]).rows.length, 0);
})();

// ---- R5: Evolve soon follows the queue --------------------------------------------------------------------------------
(function r5() {
  const roster = [mon('Kirlia', { gender: 'Female', ivAvg: 95, score: 10 }), mon('Kirlia', { gender: 'Female', ivAvg: 85, score: 40 }), mon('Kirlia', { gender: 'Female', ivAvg: 90, score: 20 })];
  const ctx = make([...EVO_FNS, 'evolveQueue', 'buildOptimizePlan', 'keepRules'], {
    candyStockFor: () => ({ candy: 999, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => roster, keepContext: () => ({ typeBest: {} }),
    keepReasons: () => ['kept'], eventHeldIds: () => new Set(), bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: p => ({ value: p.score, iv: 0, bonus: 0, measured: false, why: '' }), transferSafePool: () => [], hasRaidRole: () => false
  }, { evoTable: {}, evolutionItems: { sinnohStone: 99 }, completedIds: [] });
  t.eq('R5 the queue order is by evolution value', ctx.evolveQueue().map(r => r.p.score), [40, 20, 10]);
  t.eq('R5 Evolve soon shows the same order, not ivAvg', ctx.buildOptimizePlan(roster).evolveSoon.map(p => p.score), [40, 20, 10]);
})();

t.exit();
