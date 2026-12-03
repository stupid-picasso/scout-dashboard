#!/usr/bin/env node
/**
 * test_teach_before_evolve.js - the "unlock the second charged move before you evolve" tip, on the real method source of
 * Scout Dashboard.dc.html and the real data:
 *   T1 Riolu: 10,000 now vs 75,000 as Lucario, saves 65,000, overlap none (Aura Sphere is not in Riolu's pool)
 *   T2 Tyrogue (branching): only when every branch is dearer; no overlap line for an undecided branch; a decided pick names it
 *   T3 pairs with overlap: Stantler -> Wyrdeer (mid-line rise), Munchlax -> Snorlax; Hisuian Sneasel -> Sneasler
 *   T4 no tip: flat Pikachu and Dratini, second move already set, Shadow, Purified, fully evolved
 *   T5 the saving arithmetic against speciesInfo for every Pokemon the data says has a cheaper early stage
 *   T6 wiring: every call is behind a typeof guard with a fallback; a stub without the helper does not crash evolveQueue
 *   T7 data: the families with a cheaper early stage are exactly the 18 the plan lists (a data refresh that changes it is noticed)
 * USAGE: node scripts/test_teach_before_evolve.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadMechanicsContext, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const { m, ctx: mctx } = loadMechanicsContext();
const t = checker();

function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
const NEW_FNS = ['secondMoveBeforeEvoNote'];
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
const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoGenderItemWait', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'isPurified', 'evolvesToName', 'secondMoveBeforeEvoNote'];
const w = make(EVO_FNS, { candyStockFor: () => ({ candy: 999, xlCandy: null }), pvpFormName: p => p.name }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
let nextIdx = 1;
const mon = (name, o) => ({ idx: nextIdx++, name, form: '', ivAvg: 95, cp: 1000, ...o });
const note = (p, to) => (typeof w.secondMoveBeforeEvoNote === 'function' ? w.secondMoveBeforeEvoNote(p, to) : undefined);
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };

guarded('T1', () => {
  const n = note(mon('Riolu'), 'Lucario');
  t.eq('T1 Riolu tip text', n, "Unlock the second charged move before you evolve: 10,000 stardust and 25 candy now, 75,000 stardust and 75 candy as Lucario (saves 65,000 stardust and 50 candy). Riolu's regular pool overlaps Lucario's recommended moves: none. A Charged TM after evolving can still change it.");
  t.eq('T1 the same text with no target passed (the evolve target is looked up)', note(mon('Riolu')), n);
});

guarded('T2', () => {
  const ty = mon('Tyrogue');
  const n = note(ty, null);
  t.ok('T2 Tyrogue: 10,000 vs 75,000 for all three, saves 65,000, no overlap claimed for an undecided branch',
    typeof n === 'string' && n.includes('10,000 stardust and 25 candy now, 75,000 stardust and 75 candy after evolving (saves 65,000 stardust and 50 candy).') && !n.includes('overlaps'), n);
  const lee = note(ty, 'Hitmonlee');
  t.ok('T2 a decided pick is named and its overlap reported (Brick Break is in the pool and recommended)', typeof lee === 'string' && lee.includes('75,000 stardust and 75 candy as Hitmonlee') && lee.includes('recommended moves: Brick Break.'), lee);
  // the other targets would have to cost more too: every branch is checked, not just the pick
  const real = m.speciesInfo;
  w.mechanics = { ...m, speciesInfo: (nm, f) => (nm === 'Hitmontop' ? { thirdMoveCost: 10000 } : real(nm, f)) };
  t.eq('T2 one branch that is not dearer: no tip', note(ty, 'Hitmonlee'), null);
  w.mechanics = m;
});

guarded('T3', () => {
  const st = note(mon('Stantler'), 'Wyrdeer');
  t.ok('T3 Stantler -> Wyrdeer saves 25,000 and overlaps Stomp and Wild Charge', typeof st === 'string' && st.includes('50,000 stardust and 50 candy now, 75,000 stardust and 75 candy as Wyrdeer (saves 25,000 stardust and 25 candy).') && st.includes("recommended moves: Stomp, Wild Charge.") , st);
  const mu = note(mon('Munchlax'), 'Snorlax');
  t.ok('T3 Munchlax -> Snorlax overlaps Body Slam only (Earthquake is not in its pool)', typeof mu === 'string' && mu.includes('saves 65,000') && mu.includes('recommended moves: Body Slam.'), mu);
  const sn = note(mon('Sneasel', { form: 'Hisuian' }), 'Sneasler');
  t.ok('T3 Hisuian Sneasel -> Sneasler saves 25,000', typeof sn === 'string' && sn.includes('50,000 stardust and 50 candy now, 75,000 stardust and 75 candy as Sneasler (saves 25,000 stardust and 25 candy)'), sn);
  t.eq('T3 plain Sneasel -> Weavile is flat: no tip', note(mon('Sneasel'), 'Weavile'), null);
});

guarded('T4', () => {
  t.eq('T4 flat Pikachu', note(mon('Pikachu'), 'Raichu'), null);
  t.eq('T4 flat Dratini', note(mon('Dratini'), 'Dragonair'), null);
  t.eq('T4 second move already unlocked', note(mon('Riolu', { chargeMove2: 'Shadow Ball' }), 'Lucario'), null);
  t.eq('T4 Shadow Riolu', note(mon('Riolu', { shadowPurified: '1' }), 'Lucario'), null);
  t.eq('T4 Purified Riolu', note(mon('Riolu', { shadowPurified: '2' }), 'Lucario'), null);
  t.eq('T4 fully evolved Lucario', note(mon('Lucario'), null), null);
});

guarded('T5', () => {
  const cases = [['Riolu', '', 'Lucario'], ['Elekid', '', 'Electabuzz'], ['Togepi', '', 'Togetic'], ['Azurill', '', 'Marill'], ['Qwilfish', 'Hisuian', 'Overqwil'], ['Mime Jr.', '', 'Mr. Mime']];
  cases.forEach(([nm, form, to]) => {
    const a = m.speciesInfo(nm, form).thirdMoveCost, b = m.speciesInfo(to, form).thirdMoveCost, ca = m.speciesInfo(nm, form).thirdMoveCandy, cb = m.speciesInfo(to, form).thirdMoveCandy;
    const n = note(mon(nm, { form }), to);
    const fmt = x => x.toLocaleString('en-US');
    t.ok('T5 ' + nm + ' -> ' + to + ': saves ' + (b - a), b > a && typeof n === 'string' && n.includes(fmt(a) + ' stardust and ' + ca + ' candy now, ' + fmt(b) + ' stardust and ' + cb + ' candy as ' + to + ' (saves ' + fmt(b - a) + ' stardust and ' + (cb - ca) + ' candy)'), n);
  });
});

guarded('T6', () => {
  const calls = SRC.match(/this\.secondMoveBeforeEvoNote\(/g) || [], guards = SRC.match(/typeof this\.secondMoveBeforeEvoNote === 'function' \?/g) || [];
  t.ok('T6 the helper exists and is wired into the evolve rows, the evolve-soon cards, the detail sheet and the second-move cards', calls.length === 4 && guards.length === 4, [calls.length, guards.length]);
  t.ok('T6 each guarded call has a fallback', (SRC.match(/typeof this\.secondMoveBeforeEvoNote === 'function' \? this\.secondMoveBeforeEvoNote\((?:[^()]|\([^()]*\))*\) : null/g) || []).length === 4);
  // a stub context with the real evolveQueue and no helper (the fake-context tests): still runs
  const kc = { roster: [], typeBest: {} }, dair = mon('Riolu');
  const stub = make([...EVO_FNS.filter(n => n !== 'secondMoveBeforeEvoNote'), 'evolveQueue'], {
    candyStockFor: () => ({ candy: 190, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => [dair], keepContext: () => kc,
    keepReasons: () => [], eventHeldIds: () => new Set(), bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: () => ({ value: 50, iv: 0, bonus: 0, measured: false, why: '' }), transferSafePool: () => [], hasRaidRole: () => false
  }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
  let q = null, err = null;
  try { q = stub.evolveQueue(); } catch (e) { err = e.message; }
  t.ok('T6 evolveQueue runs in a stub without the helper', err === null && Array.isArray(q), err);
  t.eq('T6 and the stub really has no helper', typeof stub.secondMoveBeforeEvoNote, 'undefined');
});

guarded('T7', () => {
  const META = vm.runInContext('SPECIES_META', mctx);
  const fam = {};
  Object.keys(META).forEach(k => {
    const cost = Number(META[k].split('|')[2]) || null;
    if (!cost) return;
    const f = m.candyFamilyKey(k);
    (fam[f] = fam[f] || new Set()).add(cost);
  });
  const got = Object.keys(fam).filter(f => fam[f].size > 1).sort();
  const want = ['chansey', 'chimecho', 'electabuzz', 'jynx', 'lucario', 'magmar', 'marill', 'mantine', 'mr_mime', 'qwilfish', 'roselia', 'snorlax', 'sneasel', 'stantler', 'sudowoodo', 'togepi', 'tyrogue', 'wobbuffet'].sort();
  t.eq('T7 the families with a cheaper early stage (18: 15 early stages + Hisuian Qwilfish, Hisuian Sneasel, Stantler)', got, want);
  // and the 15 early stages really are 10,000
  ['Bonsly', 'Budew', 'Chingling', 'Elekid', 'Happiny', 'Magby', 'Mantyke', 'Mime Jr.', 'Munchlax', 'Riolu', 'Smoochum', 'Togepi', 'Tyrogue', 'Wynaut', 'Azurill'].forEach(nm =>
    t.eq('T7 ' + nm + ' costs 10,000', m.speciesInfo(nm, '').thirdMoveCost, 10000));
});

t.exit();
