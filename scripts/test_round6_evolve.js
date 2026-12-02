#!/usr/bin/env node
/**
 * test_round6_evolve.js - round 6 evolve gaps, on the real method source of Scout Dashboard.dc.html:
 *   D1 dustPlan reserves candy for EVERY funded evolve of a family, not just the best row
 *   D2 an event-held evolve still reserves its candy
 *   B1 a gendered branch whose stone is not in the bag stays open (male Kirlia, 0 Sinnoh Stones) instead of defaulting to Gardevoir
 *   P1 a manual pick never overrides Tyrogue's IV rule or Burmy's gender when that input is known
 *   S1 a ready, funded pre-evolution is scored on the form it becomes, and the row says 'evolve first'
 * USAGE: node scripts/test_round6_evolve.js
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
const NEW_FNS = ['evoGenderItemWait'];
const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoGenderItemWait', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'evolvesToName'];
let nextIdx = 1;
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const mon = (name, o) => ({ idx: nextIdx++, name, form: '', ivAvg: 95, cp: 1000, ...o });

// ---- D: dustPlan candy reservation -----------------------------------------------------------------------------------------
guarded('D', function dust() {
  const lvl = 20, ceiling = 22, cost = m.powerUpCostBetween(lvl, ceiling, {});
  const mk = (stub, state, roster) => make(['dustPlan'], {
    effectiveRosterForMatch: () => roster, levelCeiling: () => ceiling, baseStatsOf: p => m.BASE_STATS[p.dex], ivsOf: p => [p.atkIV, p.defIV, p.staIV],
    isShadow: () => false, isPurified: () => false, ensureCandyAiDecisions: () => {}, ...stub
  }, { dustReserve: 0, stardustBalance: 10000000, completedIds: [], candyAiDecisions: {}, ...state });
  const row = (name, need, o) => ({ p: { name, idx: name + need + Math.random() }, evo: { need, ready: true }, fundable: true, ...o });
  const charmeleon = { idx: 'b', name: 'Charmeleon', form: '', dex: 5, lvlMin: lvl, atkIV: 15, defIV: 15, staIV: 15 };
  t.ok('D the power-up costs candy', cost.candy > 0, cost);
  // 3 Charmander (25) + Charmeleon (100) funded = 175 reserved. Stock covers that plus all but one candy of the power-up.
  const queue = [row('Charmander', 25), row('Charmander', 25), row('Charmander', 25), row('Charmeleon', 100)];
  const stock = 175 + cost.candy - 1;
  const w = mk({ candyStockFor: () => ({ candy: stock, xlCandy: null }), evolveQueue: () => queue }, {}, [charmeleon]);
  t.eq('D1 candy for all four funded evolves is reserved: the power-up is not planned', w.dustPlan().rows.length, 0);
  const w2 = mk({ candyStockFor: () => ({ candy: 175 + cost.candy, xlCandy: null }), evolveQueue: () => queue }, {}, [charmeleon]);
  t.eq('D1 with exactly enough for both, the power-up is planned', w2.dustPlan().rows.length, 1);
  const unfunded = [row('Charmander', 25), row('Charmander', 25, { fundable: false })];
  const w3 = mk({ candyStockFor: () => ({ candy: 25 + cost.candy, xlCandy: null }), evolveQueue: () => unfunded }, {}, [charmeleon]);
  t.eq('D1 an unfunded row reserves nothing', w3.dustPlan().rows.length, 1);
  // contested test sees the whole family claim
  let seen = null;
  const w4 = mk({ candyStockFor: () => ({ candy: stock, xlCandy: null }), evolveQueue: () => queue, ensureCandyAiDecisions: c => { seen = c; } }, {}, [charmeleon]);
  w4.dustPlan();
  t.eq('D1 the family is contested once the SUM of its needs is counted', [seen && seen.length, seen && seen[0] && seen[0].evoRow.evo.need], [1, 175]);

  // D2 an event-held Dragonair (100) still claims its candy
  const dragonite = { idx: 'd', name: 'Dragonite', form: '', dex: 149, lvlMin: lvl, atkIV: 15, defIV: 15, staIV: 15 };
  const dcost = m.powerUpCostBetween(lvl, ceiling, {});
  const held = [{ p: { name: 'Dragonair', idx: 'h' }, evo: { need: 100, ready: true } }];
  const w5 = mk({ candyStockFor: () => ({ candy: 100 + dcost.candy - 1, xlCandy: null }), evolveQueue: () => [] }, {}, [dragonite]);
  w5._evolveHeldRows = held;
  t.eq('D2 an event-held evolve reserves its candy: the power-up is not planned', w5.dustPlan().rows.length, 0);
  const w6 = mk({ candyStockFor: () => ({ candy: 100 + dcost.candy - 1, xlCandy: null }), evolveQueue: () => [] }, {}, [dragonite]);
  t.eq('D2 with no held row the power-up is planned', w6.dustPlan().rows.length, 1);

  // D2 the real evolveQueue records the held row
  const kc = { roster: [], typeBest: {} };
  const dair = mon('Dragonair', {});
  const wq = make([...EVO_FNS, 'evolveQueue'], {
    candyStockFor: () => ({ candy: 190, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => [dair], keepContext: () => kc,
    keepReasons: () => ['kept'], eventHeldIds: () => new Set([dair.idx]), bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: () => ({ value: 50, iv: 0, bonus: 0, measured: false, why: '' }), transferSafePool: () => [], hasRaidRole: () => false
  }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
  const q = wq.evolveQueue();
  t.eq('D2 evolveQueue still drops the held row but remembers it', [q.length, (wq._evolveHeldRows || []).map(r => [r.p.name, r.evo.need])], [0, [['Dragonair', 100]]]);

  // S1 a ready, funded Dratini is scored as Dragonite and tagged
  const dratini = { idx: 's', name: 'Dratini', form: '', dex: 147, lvlMin: lvl, atkIV: 15, defIV: 15, staIV: 15 };
  const queueS = [{ p: dratini, evo: { need: 25, ready: true, to: 'Dragonite' }, fundable: true }];
  const base = mk({ candyStockFor: () => ({ candy: 9999, xlCandy: null }), evolveQueue: () => [] }, {}, [dratini]).dustPlan().rows[0];
  const ev = mk({ candyStockFor: () => ({ candy: 9999, xlCandy: null }), evolveQueue: () => queueS }, {}, [dratini]).dustPlan().rows[0];
  t.ok('S1 a funded pre-evo is scored on its evolved form', ev && base && ev.score > base.score * 1.5 && ev.evolveTo === 'Dragonite', [base && base.score, ev && ev.score]);
  const noFund = mk({ candyStockFor: () => ({ candy: 9999, xlCandy: null }), evolveQueue: () => [{ ...queueS[0], fundable: false }] }, {}, [dratini]).dustPlan().rows[0];
  t.ok('S1 an unfunded evolve keeps its own score and no tag', noFund && noFund.score === base.score && !noFund.evolveTo, noFund);
  t.ok('S1 the plan row says evolve first', SRC.includes("'  \\u00b7  evolve to ' + r.evolveTo + ' first'"));
});

// ---- B/P: branch decisions -------------------------------------------------------------------------------------------------
function evo(state, extra) {
  return make(EVO_FNS, { candyStockFor: () => ({ candy: 999, xlCandy: null }), pvpFormName: p => p.name, ...extra }, { evoTable: {}, evolutionItems: {}, completedIds: [], ...state });
}
guarded('B', function branch() {
  const maleK = mon('Kirlia', { gender: 'Male' }), femK = mon('Kirlia', { gender: 'Female' });
  let w = evo({ evolutionItems: { sinnohStone: 0 } });
  t.eq('B1 male Kirlia, 0 Sinnoh Stones: no default branch', w.evoDefaultOf(maleK), null);
  const info = w.evoInfoFor(maleK);
  t.eq('B1 the queue info is open: no target, not ready', [info.to, info.ready, info.open], [null, null, 'pick a branch, or wait for a stone']);
  t.eq('B1 a female Kirlia is still Gardevoir', w.evoDefaultOf(femK), 'Gardevoir');
  w = evo({ evolutionItems: { sinnohStone: 1 } });
  t.eq('B1 with a stone in the bag the male Kirlia is a normal open choice (no auto Gardevoir)', w.evoDefaultOf(maleK), null);
  w = evo({ evolutionItems: {} });
  t.eq('B1 stone count not logged: assumed in stock, unchanged', w.evoDefaultOf(maleK), null);
  w = evo({ evolutionItems: { sinnohStone: 0 } });
  t.eq('B1 a manual pick still decides', w.evoInfoFor({ ...maleK, evoPick: 'Gardevoir' }).to, 'Gardevoir');
  const fsn = mon('Snorunt', { gender: 'Female' }), msn = mon('Snorunt', { gender: 'Male' });
  t.eq('B1 female Snorunt, 0 stones: stays open', w.evoDefaultOf(fsn), null);
  t.eq('B1 male Snorunt can only be Glalie', w.evoDefaultOf(msn), 'Glalie');
});
guarded('P', function pick() {
  const w = evo({});
  const ty = mon('Tyrogue', { atkIV: 3, defIV: 15, staIV: 10, ivMeasured: true, evoPick: 'Hitmonlee', ivAvg: 60 });
  t.eq('P1 Tyrogue atk 3 def 15 with a Hitmonlee pick is Hitmonchan', w.evoPickOf(ty), 'Hitmonchan');
  const unk = mon('Tyrogue', { evoPick: 'Hitmonlee' });
  t.ok('P1 unknown IVs: the manual pick still applies', ['Hitmonlee', null].includes(w.evoPickOf(unk)) && w.evoPickOf(unk, true) === 'Hitmonlee', w.evoPickOf(unk));
  const bm = mon('Burmy', { gender: 'Male', evoPick: 'Wormadam' });
  t.eq('P1 male Burmy with a Wormadam pick is Mothim', w.evoPickOf(bm), 'Mothim');
  const bu = mon('Burmy', { evoPick: 'Wormadam' });
  t.eq('P1 Burmy of unknown gender keeps the pick', w.evoPickOf(bu), 'Wormadam');
  const ee = mon('Eevee', { evoPick: 'Flareon' });
  t.eq('P1 a choose-mode species still obeys the pick', w.evoPickOf(ee), 'Flareon');
});

t.exit();
