#!/usr/bin/env node
/**
 * test_iv_only_add.js - an IV read that matches no roster row is a Pokemon the IV video proves you own; the IV import offers it for adding.
 * On the real method source of Scout Dashboard.dc.html and the real mechanics data.
 *   T1 ivOnlyCandidate: a known species with a possible CP/HP is a candidate; an unknown species, an impossible CP/HP (Turtwig CP 64 / HP 95), a read with
 *      no CP or HP are not
 *   T2 mergeAppraisalImport collects the candidates of the unmatched reads in summary._ivOnly (and only when there are some)
 *   T3 a read that matches a row is never a candidate; a loose (near CP/HP) match is not either
 *   T4 a context without the helper (stubbed fake-context tests) behaves as before: no _ivOnly, no crash
 *   T5 wiring: importIvFromServer hands the candidates to addIvOnlyPokemon after its state lands; addIvOnlyPokemon adds the rows then pins the IVs
 * USAGE: node scripts/test_iv_only_add.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanicsContext, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();
function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
const METHODS = ['appraisalHintFromItem(item)', 'baseStatCandidates(item)', 'spreadFitsStars(spread, stars)', 'appraisalIvUnsure(item)', 'measuredSpreadOrder(item)',
  'unsureSpreadChoices(rec, item)', 'applyMeasuredIv(rec, item, overrides)', 'mergeAppraisalImport(rawItems)', 'commitBaked(overrides, extra)', 'pushNow()',
  'reviewRow(rec, item, iv, count)', 'solveAndApplyAppraisal(rec, item, hint, overrides)', 'approxAppraisalMatch(item, records, claimed)', 'ivOnlyCandidate(item)'];
function mk(roster, skip) {
  const ctx = { mechanics: m, state: { ivOverrides: {}, roster: [], addedPokemon: [] }, effectiveRosterForMatch: () => roster,
    isShadow: () => false, littleCupEligible: () => false, knownSpread: () => null,
    bakeOverridesIntoRecords: o => ({ overrides: o, roster: [], addedPokemon: [] }),
    setState: function (u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); }, pushCloud: () => {}, recordDistinguisher: () => '' };
  METHODS.forEach(sig => {
    if (skip && skip.some(k => sig.startsWith(k))) return;
    if (!SRC.includes('\n  ' + sig + ' {')) return;   // old source: the checks below fail instead of crashing
    const n = sig.slice(0, sig.indexOf('(')), a = sig.slice(sig.indexOf('(') + 1, -1);
    ctx[n] = new Function(...a.split(', '), body(sig + ' {')).bind(ctx);
  });
  return ctx;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const turt = m.solveIVs(m.BASE_STATS[387], 648, 95)[0];
const read = o => ({ name: 'Turtwig', dex: 387, atkIV: turt.atkIV, defIV: turt.defIV, staIV: turt.staIV, ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [], ...o });

guarded('T1', () => {
  const c = mk([]);
  t.ok('T1 the helper exists', typeof c.ivOnlyCandidate === 'function');
  if (typeof c.ivOnlyCandidate !== 'function') return;
  t.eq('T1 Turtwig 648 / 95', c.ivOnlyCandidate({ name: 'Turtwig', cp: 648, hp: 95 }), true);
  t.eq('T1 name resolved by the species table (no dex on the read)', c.ivOnlyCandidate({ name: 'Psyduck', cp: 797, hp: 102 }), true);
  t.eq('T1 impossible CP/HP (Turtwig 64 / 95)', c.ivOnlyCandidate({ name: 'Turtwig', cp: 64, hp: 95 }), false);
  t.eq('T1 unknown species', c.ivOnlyCandidate({ name: 'Stuffful', cp: 795, hp: 116 }), false);
  t.eq('T1 no HP', c.ivOnlyCandidate({ name: 'Turtwig', cp: 648, hp: null }), false);
});
guarded('T2', () => {
  const c = mk([{ idx: 1, name: 'Psyduck', dex: 54, cp: 500, hp: 80 }]);
  const sum = c.mergeAppraisalImport([read({ cp: 648, hp: 95 }), read({ name: 'Psyduck', dex: 54, cp: 797, hp: 102, atkIV: 5, defIV: 5, staIV: 5 })]);
  t.eq('T2 both unmatched reads are candidates', (sum._ivOnly || []).map(i => i.name + i.cp), ['Turtwig648', 'Psyduck797']);
  t.eq('T2 still counted unmatched', sum.unmatched, 2);
});
guarded('T3', () => {
  const c = mk([{ idx: 1, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }]);
  const exact = c.mergeAppraisalImport([read({ cp: 648, hp: 95 })]);
  t.eq('T3 an exact match is not a candidate', exact._ivOnly, undefined);
  const c2 = mk([{ idx: 1, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }]);
  const loose = c2.mergeAppraisalImport([read({ cp: 64, hp: 95 })]);
  t.eq('T3 a near-CP/HP match is not a candidate', loose._ivOnly, undefined);
});
guarded('T4', () => {
  const c = mk([], ['ivOnlyCandidate']);
  const sum = c.mergeAppraisalImport([read({ cp: 648, hp: 95 })]);
  t.eq('T4 no helper: no _ivOnly, import still runs', [sum._ivOnly, sum.unmatched], [undefined, 1]);
});
guarded('T5', () => {
  const imp = body('importIvFromServer() {');
  t.ok('T5 importIvFromServer hands the candidates on after its state lands', /_ivOnly[\s\S]*addIvOnlyPokemon/.test(imp) && /typeof this\.addIvOnlyPokemon === 'function'/.test(imp));
  const add = SRC.includes('\n  addIvOnlyPokemon(items) {') ? body('addIvOnlyPokemon(items) {') : '';
  t.ok('T5 addIvOnlyPokemon adds the rows, then pins the IVs', add.indexOf('mergeVideoImport(rows)') > 0 && add.indexOf('mergeAppraisalImport(items)') > add.indexOf('mergeVideoImport(rows)'));
});
t.exit();
