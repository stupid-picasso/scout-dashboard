#!/usr/bin/env node
/**
 * test_round7_evolve.js - round 7 evolve candy-accounting gaps, on the real method source of Scout Dashboard.dc.html:
 *   C1 chainCandyCost prices an open branching stage (Ralts is 25 + 100, not 25), so chainReady is not true on 30 candy
 *   A1 dustAllocator keys candy by family, subtracts evolve claims, and hands the PvP lane's spend to the raid lane
 *   H1 an event-held evolve is taken out of the queue's candy pool before a ready copy is funded
 *   N1 a row the Evolve list holds (littleHold, noBeat) is not scored as the evolved form in the dust plan
 *   L1 littleHeldIds files a regional form under the same slot key leagueIndexOf uses
 *   B1 a branch whose item the bag is logged out of (King's Rock 0) leaves the copy open instead of taking the other branch
 *   F1 an unfunded first queue row claims no candy in the dust plan
 * USAGE: node scripts/test_round7_evolve.js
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
    if (ctx[n]) return;
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoGenderItemWait', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'evolvesToName'];
let nextIdx = 1;
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const mon = (name, o) => ({ idx: nextIdx++, name, form: '', ivAvg: 95, cp: 1000, ...o });
const evo = (state, candy) => make(EVO_FNS, { candyStockFor: () => ({ candy: candy == null ? 999 : candy, xlCandy: null }), pvpFormName: p => p.name }, { evoTable: {}, evolutionItems: {}, completedIds: [], ...state });

guarded('C', function chain() {
  [['Ralts', 'Male', 125], ['Oddish', '', 125], ['Poliwag', '', 125]].forEach(([n, g, full]) => {
    const i = evo({}, 30).evoInfoFor(mon(n, { gender: g }));
    t.eq('C1 ' + n + ' chain bill counts the open branching stage', i.chainNeed, full);
    t.ok('C1 ' + n + ' with 30 candy is not chain-ready', i.chainReady === false, i);
    t.eq('C1 ' + n + ' with the whole bill is chain-ready', evo({}, full).evoInfoFor(mon(n, { gender: g })).chainReady, true);
  });
  t.eq('C1 a plain line is unchanged (Charmander 25 + 100)', evo({}, 30).evoInfoFor(mon('Charmander', {})).chainNeed, 125);
});

guarded('A', function allocator() {
  const A = { idx: 'a', name: 'Charmeleon', form: '', dex: 5, lvlMin: 20, atkIV: 15, defIV: 15, staIV: 15 };
  const B = { idx: 'b', name: 'Charizard', form: '', dex: 6, lvlMin: 20, atkIV: 15, defIV: 15, staIV: 15 };
  const cost = m.powerUpCostBetween(20, 30, {});
  const mk = (stock, queue, real) => {
    const w = make(['dustAllocator'].concat(real ? ['dustPlan'] : []), {
      effectiveRosterForMatch: () => [A, B], keepContext: () => ({}), isPvpWorthy: () => true, keepReasons: () => ['k'], evalLevelOf: () => ({ level: 20 }), ivsOf: () => [15, 15, 15],
      pvpAssess: () => ({ confirmed: true, rank: 98, tierRank: 1 }), keepRules: () => ({ pvpReady: { rank: 90 }, maxGoodTierRank: 3 }), gradeBaseFor: p => m.BASE_STATS[p.dex],
      isShadow: () => false, isPurified: () => false, candyStockFor: () => ({ candy: stock, xlCandy: null }), levelCeiling: () => 30, baseStatsOf: p => m.BASE_STATS[p.dex],
      ensureCandyAiDecisions: () => {}, evolveQueue: () => queue || [],
      ...(real ? {} : { dustPlan: (b, skip, used) => ({ rows: [], skip, used }) })
    }, { dustReserve: 0, stardustBalance: 1e8, completedIds: [], candyAiDecisions: {} });
    w.mechanics = { ...m, maxLevelUnderCap: () => 30 };
    return w;
  };
  t.ok('A1 the power-up costs candy', cost.candy > 0 && cost.candy * 2 > cost.candy + 1, cost);
  const r = mk(Math.floor(cost.candy * 1.5)).dustAllocator();
  t.eq('A1 two family members cannot both be planned from one pool (PvP lane)', r.pvp.rows.length, 1);
  const r2 = mk(cost.candy + 25 - 1, [{ p: { name: 'Charmander', idx: 'c' }, evo: { need: 25, ready: true }, fundable: true }]).dustAllocator();
  t.eq('A1 the evolve claim comes off the PvP lane\'s pool', r2.pvp.rows.length, 0);
  const r3 = mk(cost.candy + 25, [{ p: { name: 'Charmander', idx: 'c' }, evo: { need: 25, ready: true }, fundable: true }]).dustAllocator();
  t.eq('A1 with the claim covered the power-up is planned', r3.pvp.rows.length, 1);
  const r4 = mk(Math.floor(cost.candy * 1.5), null, true).dustAllocator();
  t.eq('A1 the raid lane starts from what the PvP lane left (real dustPlan)', [r4.pvp.rows.length, r4.raid.rows.length], [1, 0]);
});

guarded('H', function held() {
  const kc = { roster: [], typeBest: {} };
  const dair = mon('Dragonair', {}), drat = mon('Dratini', {});
  const mkQ = candy => make([...EVO_FNS, 'evolveQueue'], {
    candyStockFor: () => ({ candy, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => [dair, drat], keepContext: () => kc,
    keepReasons: () => ['kept'], eventHeldIds: () => new Set([dair.idx]), littleHeldIds: () => new Set(), evolveBeatNote: () => null, bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: () => ({ value: 50, iv: 0, bonus: 0, measured: false, why: '' })
  }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
  const q = mkQ(110).evolveQueue();
  t.eq('H1 pool 110, held Dragonair 100: Dratini (25) is not funded, 15 short', [q.length, q[0] && q[0].fundable, q[0] && q[0].shortBy], [1, false, 15]);
  const q2 = mkQ(125).evolveQueue();
  t.eq('H1 with the held claim covered, Dratini is funded with 0 left', [q2[0] && q2[0].fundable, q2[0] && q2[0].candyAfter], [true, 0]);
});

guarded('N', function dustHold() {
  const lvl = 20, ceiling = 22;
  const mk = (q, roster) => make(['dustPlan'], { effectiveRosterForMatch: () => roster, levelCeiling: () => ceiling, baseStatsOf: p => m.BASE_STATS[p.dex], ivsOf: p => [p.atkIV, p.defIV, p.staIV],
    isShadow: () => false, isPurified: () => false, ensureCandyAiDecisions: () => {}, candyStockFor: () => ({ candy: 9999, xlCandy: null }), evolveQueue: () => q },
  { dustReserve: 0, stardustBalance: 1e7, completedIds: [], candyAiDecisions: {} });
  const dratini = { idx: 's', name: 'Dratini', form: '', dex: 147, lvlMin: lvl, atkIV: 15, defIV: 15, staIV: 15 };
  const row = extra => [{ p: dratini, evo: { need: 25, ready: true, to: 'Dragonite' }, fundable: true, ...extra }];
  t.eq('N1 a plain ready row is still scored as Dragonite', (mk(row({}), [dratini]).dustPlan().rows[0] || {}).evolveTo, 'Dragonite');
  t.ok('N1 a Little Cup held row is not', !(mk(row({ littleHold: true }), [dratini]).dustPlan().rows[0] || {}).evolveTo);
  t.ok('N1 a does-not-beat row is not', !(mk(row({ noBeat: 'Does not beat your X' }), [dratini]).dustPlan().rows[0] || {}).evolveTo);
  // F1 an unfunded first row claims nothing
  const cost = m.powerUpCostBetween(lvl, ceiling, {});
  const ch = { idx: 'b', name: 'Charmeleon', form: '', dex: 5, lvlMin: lvl, atkIV: 15, defIV: 15, staIV: 15 };
  const w = make(['dustPlan'], { effectiveRosterForMatch: () => [ch], levelCeiling: () => ceiling, baseStatsOf: p => m.BASE_STATS[p.dex], ivsOf: p => [p.atkIV, p.defIV, p.staIV],
    isShadow: () => false, isPurified: () => false, ensureCandyAiDecisions: () => {}, candyStockFor: () => ({ candy: cost.candy + 10, xlCandy: null }),
    evolveQueue: () => [{ p: { name: 'Charmander', idx: 'c' }, evo: { need: 25, ready: true, to: 'Charmeleon' }, fundable: false, itemShort: true }] },
  { dustReserve: 0, stardustBalance: 1e7, completedIds: [], candyAiDecisions: {} });
  t.eq('F1 an unfunded first row claims no candy: the power-up is planned', w.dustPlan().rows.length, 1);
});

guarded('L', function little() {
  function lit(roster) {
    const w = make([...EVO_FNS, 'littleHeldIds', 'leagueIndexOf'], {
      effectiveRosterForMatch: () => roster, keepContext: r => ({ roster: r || roster }), littleCupEligible: () => true,
      goodLeagues: p => [{ lk: 'little', rank: p.r, to: p.name.toLowerCase(), form: /^(alolan|galarian)$/i.test(p.form) ? p.form.toLowerCase() : '' }],
      evoChainNames: p => [p.name], candyStockFor: () => ({ candy: 999 })
    }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
    return [...w.littleHeldIds(roster, { roster })].sort();
  }
  const a = mon('Vulpix', { form: 'Alolan', r: 96 }), b = mon('Vulpix', { form: 'Alolan', r: 95 });
  t.eq('L1 one good Alolan Vulpix is held', lit([a]), [a.idx]);
  t.eq('L1 a second good Alolan Vulpix releases the hold (same slot key as leagueIndexOf)', lit([a, b]), []);
  const p1 = mon('Vulpix', { form: '', r: 96 });
  t.eq('L1 an Alolan and a plain Vulpix are different slots: both held', lit([a, p1]), [a.idx, p1.idx].sort());
});

guarded('B', function itemWait() {
  [['Poliwhirl', 'Male'], ['Slowpoke', 'Male'], ['Poliwhirl', '']].forEach(([n, g]) => {
    const w = evo({ evolutionItems: { kingsRock: 0 } }), p = mon(n, { gender: g }), i = w.evoInfoFor(p);
    t.eq('B1 ' + n + (g ? '' : ' (gender unknown)') + ' with King\'s Rock 0 stays open', [i.to, i.ready, i.open], [null, null, 'pick a branch, or wait for the item']);
    t.eq('B1 ' + n + ' is not defaulted to a branch', w.evoDefaultOf(p), null);
  });
  const ok = evo({ evolutionItems: { kingsRock: 2 } }), pw = mon('Poliwhirl', { gender: 'Male' });
  t.ok('B1 with the item in the bag the copy is not held open by the item wait', !(ok.evoInfoFor(pw).open || '').includes('item'), ok.evoInfoFor(pw));
  const none = evo({}).evoInfoFor(mon('Poliwhirl', { gender: 'Male' }));
  t.ok('B1 an item count never logged is not a drop', !(none.open || '').includes('item'), none);
  const kir = evo({ evolutionItems: { sinnohStone: 0 } }).evoInfoFor(mon('Kirlia', { gender: 'Male' }));
  t.eq('B1 the gendered stone wording is unchanged', kir.open, 'pick a branch, or wait for a stone');
});

t.exit();
