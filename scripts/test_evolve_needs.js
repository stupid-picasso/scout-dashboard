#!/usr/bin/env node
/**
 * test_evolve_needs.js - the evolve re-audit fixes, on the real method source of Scout Dashboard.dc.html:
 *   B1 EVOLUTION_NEEDS now covers every gated evolution of the game master (walk, task, lure, time of day, full moon)
 *   B2 gated evolutions are listed last as flagged rows (evolveGatedRows), never in evolveQueue, never in Evolve soon
 *   B3 chainCandyCost carries the form (Galarian Zigzagoon: 25 + 100)
 *   B4 Kubfu's two Urshifu styles both resolve to dex 892, so the branch ranking can tell them apart
 *   B5 Evolve soon leaves out a copy the event hold took out of the queue, even when its candy is unknown
 * USAGE: node scripts/test_evolve_needs.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');

const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();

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

let pass = 0;
const failures = [];
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) pass++; else failures.push('  ' + name + '\n    expected: ' + e + '\n    actual:   ' + a);
}

const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'evolvesToName'];
let nextIdx = 1;
const mon = (name, o) => ({ idx: nextIdx++, name, form: '', ...o });
const evoCtx = (candy, more, stubs, state) => make([...EVO_FNS, ...(more || [])], { candyStockFor: () => ({ candy, xlCandy: null }), pvpFormName: p => p.name, ...stubs }, { evoTable: {}, evolutionItems: {}, completedIds: [], ...state });

// ---- B1: the need text per class, through evoInfoFor -------------------------------------------------------------
(function b1Needs() {
  const ctx = evoCtx(999);
  const need = (n, form) => { const i = ctx.evoInfoFor(mon(n, { form: form || '' })); return i ? [i.req, i.ready] : [null, null]; };
  check('B1 Feebas needs a 20 km buddy walk and is never ready', need('Feebas'), ['needs a 20 km buddy walk', false]);
  check('B1 Pawmo 25 km, Bonsly 15 km, Woobat 1 km', [need('Pawmo')[0], need('Bonsly')[0], need('Woobat')[0]], ['needs a 25 km buddy walk', 'needs a 15 km buddy walk', 'needs a 1 km buddy walk']);
  check('B1 Primeape, Bisharp, Pancham, Spritzee, Swirlix, Poipole, Snom, Floette (any colour) need a task',
    ['Primeape', 'Bisharp', 'Pancham', 'Spritzee', 'Swirlix', 'Poipole', 'Snom'].map(n => need(n)[0]).concat([need('Floette')[0], need('Floette', 'Blue')[0]]), Array(9).fill('needs a special task'));
  check('B1 Hisuian Qwilfish and Hisuian Sneasel need a task; the plain species do not', [need('Qwilfish', 'Hisuian')[0], need('Sneasel', 'Hisuian')[0], need('Qwilfish')[0], need('Sneasel')[0]], ['needs a special task', 'needs a special task', null, null]);
  check('B1 Hisuian Sliggoo needs a Rainy Lure (plain Sliggoo does not, round 4), Crabrawler a Glacial Lure, Magneton the Magnetic one', [need('Sliggoo', 'Hisuian')[0], need('Crabrawler')[0], need('Magneton')[0]], ['needs a Rainy Lure', 'needs a Glacial Lure', 'needs a Magnetic Lure']);
  check('B1 Tyrunt, Yungoos, Fomantis need daytime; Amaura needs night', ['Tyrunt', 'Yungoos', 'Fomantis', 'Amaura'].map(n => need(n)[0]), ['needs daytime', 'needs daytime', 'needs daytime', 'needs night']);
  check('B1 Ursaring needs a full moon', need('Ursaring')[0], 'needs a full moon');
  check('B1 a candy-only evolution (Pidgey) and Rockruff (day or night) carry no need', [need('Pidgey')[0], need('Rockruff')[0]], [null, null]);
  check('B1 the table is generated and covers 30+ species', Object.keys(m.EVOLUTION_NEEDS).length >= 30, true);
})();

// ---- B2: flagged rows, never ready -------------------------------------------------------------------------------
(function b2Flagged() {
  const roster = [
    mon('Sliggoo', { form: 'Hisuian', ivAvg: 80, have: 500 }),   // candy there, needs a Rainy Lure: flagged
    mon('Kirlia', { gender: 'Female', ivAvg: 80, have: 500 }),   // plain ready row
    mon('Feebas', { ivAvg: 80, have: 10 }),    // candy short AND gated: not shown (candy is not ready)
    mon('Tyrunt', { ivAvg: 80, have: 500, held: true }) // event-held: not shown
  ];
  const ctx = make([...EVO_FNS, 'evolveQueue', 'evolveGatedRows', 'buildOptimizePlan', 'keepRules'], {
    candyStockFor: p => ({ candy: p.have, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => roster, keepContext: () => ({ typeBest: {} }),
    keepReasons: () => ['kept'], eventHeldIds: () => new Set(roster.filter(p => p.held).map(p => p.idx)), bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: () => ({ value: 10, iv: 0, bonus: 0, measured: false, why: '' }), transferSafePool: () => [], hasRaidRole: () => false
  }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
  const q = ctx.evolveQueue();
  check('B2 the ready queue is unchanged: no flagged row in it, nothing counted as ready', q.map(r => r.p.name), ['Kirlia']);
  const g = ctx.evolveGatedRows();
  check('B2 the flagged list holds the candy-ready lure row only', g.map(r => [r.p.name, r.flag, r.gated]), [['Sliggoo', 'candy ready, needs a Rainy Lure', true]]);
  check('B2 a flagged row is not ready (ready false) and not fundable', [g[0].evo.ready, g[0].fundable], [false, undefined]);
  check('B2 Evolve soon does not list the flagged row', ctx.buildOptimizePlan(roster).evolveSoon.map(p => p.name), ['Kirlia']);
  // one row per species and form, the best copy, with the copy count
  roster.push(mon('Sliggoo', { form: 'Hisuian', ivAvg: 90, have: 500 }));
  const g2 = ctx.evolveGatedRows();
  check('B2 several copies of one gated species collapse to one row with the copy count', [g2.length, g2[0].copies], [1, 2]);
  roster.pop();
  // the Today render wires them in last
  check('B2 the Today list appends the flagged rows after the ready ones', /\[\.\.\.evoShown, \.\.\.evoGated\]/.test(SRC), true);
})();

// ---- B3: chainCandyCost keeps the form ---------------------------------------------------------------------------
(function b3Chain() {
  const ctx = evoCtx(999);
  check('B3 Galarian Zigzagoon chain is 25 + 100', ctx.chainCandyCost(mon('Zigzagoon', { form: 'Galarian' })), 125);
  check('B3 plain Zigzagoon is still the 50 of Linoone', ctx.chainCandyCost(mon('Zigzagoon')), 50);
  check('B3 Squirtle is still 25 + 100', ctx.chainCandyCost(mon('Squirtle')), 125);
})();

// ---- B4: both Urshifu styles resolve ------------------------------------------------------------------------------
(function b4Urshifu() {
  check('B4 both styles resolve to dex 892', [m.resolveDexByName('Urshifu-single-strike'), m.resolveDexByName('Urshifu-rapid-strike'), m.resolveDexByName('Urshifu')], [892, 892, 892]);
  const ctx = evoCtx(999, [], {}, {});
  const p = mon('Kubfu', { ivMeasured: true, atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100 });
  const opts = ctx.evoBranchOptions(p).opts;
  check('B4 both styles are ranked (a value each)', opts.map(o => o.value != null), [true, true]);
  check('B4 the two styles differ in value, so the default can be Rapid Strike', opts[0].value !== opts[1].value, true);
  check('B4 exactly one style carries the best mark', opts.filter(o => o.best).length, 1);
})();

// ---- B5: Evolve soon leaves out an event-held copy with unknown candy ---------------------------------------------
(function b5Held() {
  const roster = [mon('Kirlia', { gender: 'Female', ivAvg: 80, have: null, held: true }), mon('Kirlia', { gender: 'Female', ivAvg: 70, have: null })];
  const ctx = make([...EVO_FNS, 'evolveQueue', 'buildOptimizePlan', 'keepRules'], {
    candyStockFor: p => ({ candy: p.have, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => roster, keepContext: () => ({ typeBest: {} }),
    keepReasons: () => ['kept'], eventHeldIds: () => new Set(roster.filter(p => p.held).map(p => p.idx)), bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: () => ({ value: 0, iv: 0, bonus: 0, measured: false, why: '' }), transferSafePool: () => [], hasRaidRole: () => false
  }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
  check('B5 the held copy is not in the queue either', ctx.evolveQueue().map(r => r.p.idx), [roster[1].idx]);
  check('B5 Evolve soon lists only the copy that is not held', ctx.buildOptimizePlan(roster).evolveSoon.map(p => p.idx), [roster[1].idx]);
})();

if (failures.length) { console.error('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('test_evolve_needs: ' + pass + ' checks passed');
