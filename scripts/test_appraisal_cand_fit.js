#!/usr/bin/env node
/**
 * test_appraisal_cand_fit.js - a read the reader flagged suspect (bars fit none of its row's CP/HP spreads) that matches ONE open row on name + CP + HP is applied
 * as an ESTIMATED IV when exactly one spread the row's CP/HP allow lies within 1 point per stat of the bars.
 *   C1 one spread near the bars: applied, estimated (not measured), listed in candMatched, review row applied
 *   C2 no spread near the bars, or several: stays a contradiction, nothing written
 *   C3 never: a conflicting read, a row that already has IVs, two reads on one row, a non-flagged read
 *   C4 a context without the helper behaves as before
 * USAGE: node scripts/test_appraisal_cand_fit.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanicsContext, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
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
  'reviewRow(rec, item, iv, count)', 'solveAndApplyAppraisal(rec, item, hint, overrides)', 'approxAppraisalMatch(item, records, claimed)', 'ivOnlyCandidate(item)',
  'cpLessMatch(item, records, claimed)', 'ivDuplicatesRow(item, records, overrides)', 'cpFoldSound(item)', 'ivsOf(p)',
  'readFlagOf(item, re)', 'cpNearRow(readCp, rowCp)', 'clippedOfRow(item, records)', 'noCpPass(bare, left, records, overrides, claimed)', 'candFitPick(rec, item, all)', 'cpNearRow(readCp, rowCp)', 'rcText(proven, noIv)'];
function mk(roster, skip) {
  const ctx = { mechanics: m, state: { ivOverrides: {}, roster: [], addedPokemon: [] }, effectiveRosterForMatch: () => roster,
    isShadow: () => false, littleCupEligible: () => false, knownSpread: () => null,
    bakeOverridesIntoRecords: o => ({ overrides: o, roster: [], addedPokemon: [] }),
    setState: function (u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); }, pushCloud: () => {}, recordDistinguisher: () => '' };
  METHODS.forEach(sig => {
    if (skip && skip.some(k => sig.startsWith(k))) return;
    if (!SRC.includes('\n  ' + sig + ' {')) return;
    const n = sig.slice(0, sig.indexOf('(')), a = sig.slice(sig.indexOf('(') + 1, -1);
    ctx[n] = new Function(...a.split(', '), body(sig + ' {')).bind(ctx);
  });
  return ctx;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const DEX = 387;   // Turtwig
// Spreads of 1066/122 (fixture): pick the bars one point off the only spread near them.
const sols = (m.solveIVs(m.BASE_STATS[DEX], 1066, 122) || []).map(s => [s.atkIV, s.defIV, s.staIV]);
const near = b => sols.filter(s => s.every((v, i) => Math.abs(v - b[i]) <= 1));
// bars B: exactly one fitting spread within 1, and B itself does not fit.
let B = null;
for (let a = 0; a <= 15 && !B; a++) for (let d = 0; d <= 15 && !B; d++) for (let s = 0; s <= 15 && !B; s++) {
  if (!sols.some(x => String(x) === String([a, d, s])) && near([a, d, s]).length === 1) B = [a, d, s];
}
let MANY = null;
for (let a = 0; a <= 15 && !MANY; a++) for (let d = 0; d <= 15 && !MANY; d++) for (let s = 0; s <= 15 && !MANY; s++) {
  if (!sols.some(x => String(x) === String([a, d, s])) && near([a, d, s]).length > 1) MANY = [a, d, s];
}
let NONE = null;
for (let a = 0; a <= 15 && !NONE; a++) for (let d = 0; d <= 15 && !NONE; d++) for (let s = 0; s <= 15 && !NONE; s++) {
  if (!sols.some(x => String(x) === String([a, d, s])) && near([a, d, s]).length === 0) NONE = [a, d, s];
}
const row = (idx, o) => ({ idx, name: 'Turtwig', dex: DEX, cp: 1066, hp: 122, ...o });
const read = (b, o) => ({ name: 'Turtwig', dex: DEX, cp: 1066, hp: 122, atkIV: b[0], defIV: b[1], staIV: b[2], ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [],
  ivCandidateSets: [[b[0]], [b[1]], [b[2]]], ['iv' + 'Suspect']: true, ...o });
const ov = (c, idx) => c.state.ivOverrides[idx];
guarded('C0', () => t.ok('C0 fixture bars found', !!(B && MANY && NONE)));
guarded('C1', () => {
  const c = mk([row(1)]);
  const sum = c.mergeAppraisalImport([read(B)]);
  const o = ov(c, 1), want = near(B)[0];
  t.eq('C1 the one near spread is NOT applied', o, undefined);
  t.eq('C1 estimated: not measured, not manual', [!!(o && o.ivMeasured), !!(o && o.ivManual)], [false, false]);
  t.eq('C1 counts + candMatched', [sum.applied, sum.contradiction, sum.candMatched && sum.candMatched.length, sum._review[0]._status], [0, 0, 1, 'unsure']);
  const txt = c.rcText([], { rows: [], counts: { appraisal: 0, manual: 0, estimated: 0, none: 0 }, total: 0 });
  t.ok('C1 report text exists', typeof txt === 'string');
});
guarded('C2', () => {
  [NONE, MANY].forEach((b, k) => {
    const c = mk([row(1)]);
    const sum = c.mergeAppraisalImport([read(b)]);
    t.eq('C2 ' + (k ? 'several' : 'no') + ' near spreads: nothing written, still a contradiction', [ov(c, 1), sum.applied, sum.contradiction, sum.candMatched], [undefined, 0, 1, undefined]);
  });
});
guarded('C3', () => {
  let c = mk([row(1)]);
  let sum = c.mergeAppraisalImport([read(B, { ivConflict: true })]);
  t.eq('C3 conflicting read', [ov(c, 1), sum.applied], [undefined, 0]);
  c = mk([row(1, { atkIV: 1, defIV: 2, staIV: 3 })]);
  sum = c.mergeAppraisalImport([read(B)]);
  t.eq('C3 row with IVs already', [ov(c, 1), sum.applied], [undefined, 0]);
  c = mk([row(1)]);
  sum = c.mergeAppraisalImport([read(B), read(MANY)]);
  t.eq('C3 two reads on one row', [ov(c, 1), sum.applied], [undefined, 0]);
  c = mk([row(1), row(2)]);
  sum = c.mergeAppraisalImport([read(B)]);
  t.eq('C3 two rows with the same name + CP + HP', [ov(c, 1), ov(c, 2), sum.applied], [undefined, undefined, 0]);
  c = mk([row(1)]);
  sum = c.mergeAppraisalImport([read(B, { ['iv' + 'Suspect']: false })]);
  t.eq('C3 a read the reader did not flag is not routed here', [ov(c, 1), sum.applied], [undefined, 0]);
});
guarded('C5', () => {
  // a trusted read of the same species + HP, CP one digit off: the suspect read is its misread copy
  const real = read(sols[0], { cp: 1067, ['iv' + 'Suspect']: false });
  let c = mk([row(1)]);
  let sum = c.mergeAppraisalImport([read(B), real]);
  t.eq('C5 a high-confidence unflagged read one digit off: not applied', [ov(c, 1), sum.candMatched], [undefined, undefined]);
  c = mk([row(1)]);
  sum = c.mergeAppraisalImport([read(B), { ...real, barConfidence: 'low' }]);
  t.eq('C5 a low-confidence near read does not block', [!!ov(c, 1), sum.applied, sum.candMatched && sum.candMatched.length], [false, 0, 1]);
  c = mk([row(1)]);
  sum = c.mergeAppraisalImport([read(B), { ...real, hp: 99 }]);
  t.eq('C5 a near-CP read of another HP does not block', [!!ov(c, 1), sum.applied, sum.candMatched && sum.candMatched.length], [false, 0, 1]);
  c = mk([row(1)]);
  sum = c.mergeAppraisalImport([read(B), { ...real, ['iv' + 'Suspect']: true }]);
  t.eq('C5 a suspect near read does not block', [!!ov(c, 1), sum.applied, sum.candMatched && sum.candMatched.length], [false, 0, 1]);
});
guarded('C4', () => {
  const c = mk([row(1)], ['candFitPick']);
  const sum = c.mergeAppraisalImport([read(B)]);
  t.eq('C4 no helper: as before', [ov(c, 1), sum.applied, sum.contradiction], [undefined, 0, 1]);
});
t.exit();
