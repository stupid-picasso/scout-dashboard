#!/usr/bin/env node
/**
 * test_cpless_row_fill.js - a detail import fills an existing CP-less roster row instead of adding a twin. On the real method source.
 *   T1 Noivern CP 2828 (real read from detail run 61c2ae1) vs the CP-less roster row with the same HP, weight and height: updated, not inserted,
 *      the row gets the CP and the incoming fields; the summary says cpFilled 1 and lists it
 *   T2 two CP-less rows with the same key: insert as before (and no cpFilled key)
 *   T3 weight or height missing or different on either side: insert
 *   T4 a row with a CP is not touched by the fill, and an exact match still updates
 *   T5 a CP-less row is claimed once: two different CPs for it -> both insert; two frames of the same CP -> one fill
 *   T6 an owner-measured IV pin on the row is kept
 *   T7 a context without the helpers (stubbed tests) imports as before
 * USAGE: node scripts/test_cpless_row_fill.js
 * IMPORT_SRC=<path> points it at another copy of the source (used to prove the tests fail on the old one).
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.IMPORT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const t = checker(), eq = t.eq, ok = t.ok;
const mechanics = loadMechanics();
const REAL = ['readItems', 'matchRecord', 'solveIvs', 'ivPatchFor', 'diffRecord', 'updatePatch', 'newRecord', 'mergeCandy', 'commitImport', 'mergeVideoImport',
  'baseStatCandidates', 'knownSpread', 'isRemoved', 'shinyPatch', 'maxPatch', 'emptyLeague', 'isShadow', 'candyKey', 'candyLocked', 'statusFixNote',
  'sizeNum', 'cpLessFillPlan'];
function makeCtx(state, skip) {
  const ctx = {
    mechanics, state: { ivOverrides: {}, candyInventory: {}, typeTable: {}, addedPokemon: [], roster: [], removedIds: [], ...(state || {}) },
    setState(u) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); }, setStardust() {},
    logMegaScans() {}, noteMaxParticles() {}, coalesceFragments: items => items, effectiveRosterForMatch: () => [], recoverItemCp() {},
    importCheck: () => [], holdImportItems() {}, removedIdsWithout: (rec, ids) => ids, littleCupEligible: () => true
  };
  REAL.forEach(n => { if (skip && skip.includes(n)) return; const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
// The real read of this Noivern (detail run 61c2ae1): CP covered by the Pokemon, HP 169, 139.93kg, 2.29m.
const NOI = { name: 'Noivern', gender: 'M', cp: 2828, cpCovered: true, cpVisible: '?2??', hp: 169, candy: 534, xlCandy: 48, stardust: 2543591, powerUpCandy: 12,
  powerUpIsXl: false, type: 'Flying / Dragon', weight: '139.93kg', height: '2.29m', fastMove: 'Bite', chargeMove1: 'Heat Wave', lucky: false, shadow: false, shiny: false, favorite: false };
const row = (idx, o) => ({ idx, name: 'Noivern', dex: 715, cp: null, hp: 169, weight: '139.93kg', height: '2.29m', quickMove: 'Bite', chargeMove: 'Heat Wave', form: null, ...o });
const run = (roster, items, state, skip) => { const c = makeCtx({ roster, ...(state || {}) }, skip); const s = c.mergeVideoImport(items.map(x => ({ ...x }))); return { c, s }; };
const added = c => c.state.addedPokemon;

(function noivern() {
  const { c, s } = run([row(394)], [NOI]);
  eq('T1 updated 1, inserted 0', [s.updated, s.inserted], [1, 0]);
  eq('T1 no twin added', added(c).length, 0);
  eq('T1 the row got the CP, kept HP', [c.state.ivOverrides[394].cp, c.state.ivOverrides[394].hp], [2828, 169]);
  eq('T1 summary', [s.cpFilled, s.cpFilledRows], [1, [{ idx: 394, name: 'Noivern', cp: 2828 }]]);
  ok('T1 the change log names the fill', s.changeLog.some(x => /CP filled in: 2828/.test(x.changes)));
  const w = run([row(394)], [{ ...NOI, weight: 139.93, height: 2.29 }]);
  eq('T1 numeric weight/height on the incoming side compare equal', [w.s.updated, w.s.inserted], [1, 0]);
})();
(function twoRows() {
  const { c, s } = run([row(1), row(2)], [NOI]);
  eq('T2 two look-alike CP-less rows: insert as today', [s.updated, s.inserted, added(c).length], [0, 1, 1]);
  ok('T2 no cpFilled key', !('cpFilled' in s) && !('cpFilledRows' in s));
  const a = run([row(1), row(2, { hp: 170 })], [NOI]);
  eq('T2 a different HP is not a look-alike: the right row fills', [a.s.updated, a.s.inserted, Object.keys(a.c.state.ivOverrides)], [1, 0, ['1']]);
})();
(function missing() {
  [['row weight', [row(1, { weight: null })], NOI], ['row height', [row(1, { height: '' })], NOI], ['item weight', [row(1)], { ...NOI, weight: null }], ['item height', [row(1)], { ...NOI, height: undefined }],
    ['other weight', [row(1, { weight: '139.9kg' })], NOI], ['other height', [row(1, { height: '2.3m' })], NOI]]
    .forEach(([n, r, it]) => { const o = run(r, [it]); eq('T3 ' + n + ': insert', [o.s.updated, o.s.inserted, 'cpFilled' in o.s], [0, 1, false]); });
})();
(function withCp() {
  const a = run([row(1, { cp: 2800 })], [NOI]);
  eq('T4 a row with a CP is not filled or changed: the read inserts', [a.s.updated, a.s.inserted, Object.keys(a.c.state.ivOverrides).length], [0, 1, 0]);
  const b = run([row(1, { cp: 2828 })], [NOI]);
  eq('T4 an exact match still updates and is not a fill', [b.s.updated, b.s.inserted, 'cpFilled' in b.s], [1, 0, false]);
  const d = run([row(1, { cp: 2828 }), row(2)], [NOI]);
  eq('T4 an exact match wins, the CP-less row stays alone', [d.s.updated, Object.keys(d.c.state.ivOverrides)], [1, ['1']]);
})();
(function claimedOnce() {
  const o = run([row(1)], [NOI, { ...NOI, cp: 2790 }]);
  eq('T5 two different CPs want one row: neither fills, both insert', [o.s.updated, o.s.inserted, 'cpFilled' in o.s], [0, 2, false]);
  const f = run([row(1)], [NOI, { ...NOI, candy: 600 }]);
  eq('T5 two frames of the same CP are one claimant: the row is filled', [f.s.inserted, f.s.cpFilled], [0, 1]);
})();
(function pin() {
  const o2 = run([row(1)], [NOI], { ivOverrides: { 1: { atkIV: 14, defIV: 15, staIV: 15, ivMeasured: true, favorite: true } } });
  const ov2 = o2.c.state.ivOverrides[1];
  eq('T6 an owner override survives the fill', [o2.s.cpFilled, ov2.atkIV, ov2.favorite, ov2.cp], [1, 14, true, 2828]);
  const o3 = run([row(1, { atkIV: 14, defIV: 15, staIV: 15, ivMeasured: true })], [{ ...NOI, atkIV: 1, defIV: 2, staIV: 3, dex: 715 }]);
  const ov3 = o3.c.state.ivOverrides[1];
  eq('T6 measured IVs on the row are kept against a disagreeing scan', [o3.s.cpFilled, ov3.atkIV == null || ov3.atkIV === 14], [1, true]);
})();
(function stub() {
  const r = run([row(1)], [NOI], null, ['cpLessFillPlan', 'sizeNum']);
  eq('T7 no helper in context: imports as before (insert), no crash', [r.s.updated, r.s.inserted], [0, 1]);
  const r2 = run([row(1)], [NOI], null, ['sizeNum']);
  eq('T7 no sizeNum alone: still fills', r2.s.cpFilled, 1);
})();
t.exit();
