#!/usr/bin/env node
/**
 * test_pvp_special_evo.js - the "Power up or evolve" rows of the PvP page show the evolve step too: the candy of every stage on the way, the item or task the
 * game asks for (the evolve planner's own wording), and the stock check counts the evolve candy. A row whose step the app cannot verify (a task, a lure, a walk) is
 * kept and sorts after rows with no such step among exact ties. Same-form rows are unchanged.
 * Methods are extracted from Scout Dashboard.dc.html and run against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_special_evo.js     (SPECIAL_EVO_SRC runs it against another copy of the page, e.g. origin/main, where it must fail)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.SPECIAL_EVO_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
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
const NAMES = ['evoWalkOf', 'evoBranchMap', 'evoBranchTable', 'evoBranchSource', 'evoBranchKey', 'evoPickOf', 'evoBranchMode', 'evoDefaultOf', 'evoBranchOptions',
  'evoGenderItemWait', 'evoRecordFor', 'evolveBlocked', 'pvpFormName', 'evoFormBase', 'evolvedFormFits', 'powerUpPlanFor', 'evoChainNames', 'evoChainNamesRaw',
  'candyKey', 'candyRecFor', 'evolveStepsFor', 'evolveNeedFor', 'powerUpCostFor', 'keepRules', 'baseStatsOf'];
function makeCtx(inv, over) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, evoTable: {}, evolutionItems: {}, candyInventory: inv || {}, stardustBalance: 10000000 } };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, { isShadow: () => false, isPurified: () => false, ivsOf: p => [p.atkIV, p.defIV, p.staIV], baseStatsOf: p => m.BASE_STATS[p.dex],
    evalLevelOf: p => ({ level: p.lvlMin }), needsAppraisal: () => false }, over || {});
  // Against origin/main (no powerUpCostFor) these checks must fail on behaviour: this stands in for the row builder as it was there (power-up price only).
  if (!ctx.powerUpCostFor) ctx.powerUpCostFor = (p, plan) => {
    const cost = plan.lv != null && plan.lv < plan.target ? m.powerUpCostBetween(plan.lv, plan.target, {}) : null;
    const inv0 = ctx.candyRecFor(p.name) || {}, short = [];
    if (cost && Number.isFinite(inv0.candy) && cost.candy > inv0.candy) short.push('candy');
    return { cost, short, evoLine: '', evoLevel: 0, costLine: cost ? cost.dust.toLocaleString() + ' stardust · ' + cost.candy + ' candy' + (short.length ? ' · SHORT ON ' + short.join(' + ').toUpperCase() : '') : '' };
  };
  return ctx;
}
const dexOf = n => m.resolveDexByName(n);
const mon = (name, o) => ({ idx: name, name, dex: dexOf(name), atkIV: 8, defIV: 14, staIV: 14, lvlMin: 12, lvlMax: 12, cp: 700, form: '', ...o });
const band = { great: { floor: 1300, cap: 1500 }, ultra: { floor: 2300, cap: 2500 } };
const fam = n => m.candyFamilyKey(n);
const rich = n => ({ [fam(n)]: { candy: 9999, xlCandy: 9999 } });
// One row as the page builds it: the plan for the form the rank is for, then its cost line.
function rowFor(ctx, p, to, lk) {
  const plan = ctx.powerUpPlanFor({ ...p, [lk]: { rankPct: 95, evolvesTo: to || p.name } }, lk, band[lk], null);
  return plan ? { plan, ...ctx.powerUpCostFor({ ...p, [lk]: { rankPct: 95, evolvesTo: to || p.name } }, plan) } : null;
}

// ---- Table: (species, form it is ranked as, league) -> evolve segment, the condition note and how hard the condition is (0 none, 1 item / 200+ candy, 2 task, lure, walk)
const CASES = [
  ['Meltan', 'Melmetal', 'ultra', 'evolve: 400 candy', '', 1],
  ['Swablu', 'Altaria', 'great', 'evolve: 400 candy', '', 1],
  ['Primeape', 'Annihilape', 'ultra', 'evolve: 100 candy', 'needs a special task', 2],
  ['Mankey', 'Annihilape', 'ultra', 'evolve: 150 candy (50 + 100)', 'Annihilape: needs a special task', 2],
  ['Mankey', 'Primeape', 'great', 'evolve: 50 candy', '', 0],
  ['Floette', 'Florges', 'ultra', 'evolve: 100 candy', 'needs a special task', 2],
  ['Dusclops', 'Dusknoir', 'ultra', 'evolve: 100 candy', 'needs Sinnoh Stone', 1],
  ['Togetic', 'Togekiss', 'ultra', 'evolve: 100 candy', 'needs Sinnoh Stone', 1],
  ['Inkay', 'Malamar', 'great', 'evolve: 50 candy', 'needs the phone held upside down', 2],
  ['Bisharp', 'Kingambit', 'ultra', 'evolve: 100 candy', 'needs a special task', 2],
  ['Onix', 'Steelix', 'ultra', 'evolve: 50 candy', 'needs Metal Coat', 1],
  ['Pawniard', 'Bisharp', 'great', 'evolve: 50 candy', '', 0]
];
CASES.forEach(([name, to, lk, seg, note, lvl]) => {
  const ctx = makeCtx(rich(name));
  const r = rowFor(ctx, mon(name), to, lk);
  t.ok(name + ' -> ' + to + ' has a row', !!r && !r.plan.sameForm, r && r.plan);
  if (!r) return;
  t.ok(name + ' -> ' + to + ': cost line has "' + seg + '"', r.costLine.indexOf(seg) >= 0, r.costLine);
  t.eq(name + ' -> ' + to + ': condition note', r.evoLine, note);
  t.eq(name + ' -> ' + to + ': how hard the condition is', r.evoLevel, lvl);
  t.ok(name + ' -> ' + to + ': enough stock, not short', r.short.length === 0, r.short);
});

// ---- A multi-step chain: each stage's own condition, in order (Mankey's first step has none, Primeape's does)
(function chain() {
  const ctx = makeCtx(rich('Mankey'));
  const need = ctx.evolveNeedFor ? ctx.evolveNeedFor(mon('Mankey'), 'Annihilape') : null;
  t.ok('Mankey -> Annihilape has two stages', !!need && need.stages.length === 2, need);
  if (need) t.eq('stages and their candy', need.stages.map(s => s.from + '>' + s.to + ':' + s.candy), ['Mankey>Primeape:50', 'Primeape>Annihilape:100']);
  if (need) t.eq('total candy over every stage', need.candy, 150);
})();

// ---- A row that does not evolve is unchanged: the power-up price only, nothing added
(function same() {
  const ctx = makeCtx(rich('Azumarill'));
  const r = rowFor(ctx, mon('Azumarill', { cp: 900, lvlMin: 20, lvlMax: 20, atkIV: 1, defIV: 15, staIV: 14 }), null, 'great');
  t.ok('a same-form row exists', !!r && r.plan.sameForm, r && r.plan);
  if (r) {
    t.ok('same-form cost line is the power-up price alone', /^[\d,]+ stardust · \d+ candy( · \d+ XL)?$/.test(r.costLine), r.costLine);
    t.eq('same-form row has no condition note and sorts as before', [r.evoLine, r.evoLevel], ['', 0]);
  }
})();

// ---- Stock: the evolve candy counts with the power-up candy
(function stock() {
  const p = mon('Meltan');
  const rowWith = candy => rowFor(makeCtx({ [fam('Meltan')]: { candy, xlCandy: 9999 } }), p, 'Melmetal', 'ultra');
  const base = rowWith(9999), powerCandy = base.cost.candy;
  t.ok('Meltan power-up candy is a small number (test data sanity)', powerCandy > 0 && powerCandy < 400, powerCandy);
  t.ok('stock covers power-up and the 400 evolve candy: not short', rowWith(powerCandy + 400).short.indexOf('candy') < 0, rowWith(powerCandy + 400).costLine);
  const tight = rowWith(powerCandy + 399);
  t.ok('one candy short of power-up + evolve: SHORT ON CANDY', tight.short.indexOf('candy') >= 0 && /SHORT ON CANDY/.test(tight.costLine), tight.costLine);
  t.ok('stock that covers the power-up alone is still short once the evolve step is counted', rowWith(powerCandy + 10).short.indexOf('candy') >= 0, rowWith(powerCandy + 10).costLine);
  // Mankey -> Annihilape: both stages are paid from the one family pool
  const mk = candy => rowFor(makeCtx({ [fam('Mankey')]: { candy, xlCandy: 9999 } }), mon('Mankey'), 'Annihilape', 'ultra');
  const pc = mk(9999).cost.candy;
  t.ok('Mankey: power-up + 150 evolve candy covered', mk(pc + 150).short.indexOf('candy') < 0);
  t.ok('Mankey: one under power-up + 150 is short', mk(pc + 149).short.indexOf('candy') >= 0);
  // A later stage whose candy pool has no logged stock is marked unknown, not guessed and not called short
  const fams = { Mankey: 'mk', Primeape: 'pr', Annihilape: 'pr' };
  const ctx = makeCtx({ mk: { candy: 9999, xlCandy: 9999 } }, { candyKey: n => fams[n] || String(n).toLowerCase() });
  const r = rowFor(ctx, mon('Mankey'), 'Annihilape', 'ultra');
  t.ok('stage 2 candy not logged: marked unknown in the note', /candy stock not logged for Primeape/.test(r.evoLine), r.evoLine);
  t.ok('stage 2 candy not logged: not called short', r.short.indexOf('candy') < 0, r.costLine);
  const ctx2 = makeCtx({ mk: { candy: 9999 }, pr: { candy: 99 } }, { candyKey: ctx.candyKey });
  t.ok('stage 2 pool logged but too small: SHORT ON CANDY', rowFor(ctx2, mon('Mankey'), 'Annihilape', 'ultra').short.indexOf('candy') >= 0);
})();

// ---- Order: among exact ties a row with a task-style condition goes after one without; item rows between; the rest of the order is untouched
(function order() {
  const mt = /upList\.sort\(([^;]*)\);/.exec(SRC);
  t.ok('the list is sorted by a comparator', !!mt);
  if (!mt) return;
  const cmp = new Function('return ' + mt[1])();
  const row = (n, tier, rank, sp, dust) => ({ n, sortTier: tier, sortRank: rank, sortSpecial: sp, sortDust: dust });
  const rows = [row('task', 0, 95, 2, 10), row('plain', 0, 95, 0, 90), row('item', 0, 95, 1, 50), row('better', 0, 96, 2, 999), row('lowerTier', 1, 99, 0, 1)];
  t.eq('same tier and rank: no condition, item, then task; rank and tier still come first', rows.slice().sort(cmp).map(r => r.n), ['better', 'plain', 'item', 'task', 'lowerTier']);
  const none = [row('a', 0, 95, 0, 30), row('b', 0, 95, 0, 10), row('c', 0, 94, 0, 5)];
  t.eq('rows without a condition keep today\'s order (rank, then cheaper dust)', none.slice().sort(cmp).map(r => r.n), ['b', 'a', 'c']);
})();

t.exit();
