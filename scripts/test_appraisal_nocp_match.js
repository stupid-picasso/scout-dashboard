#!/usr/bin/env node
/**
 * test_appraisal_nocp_match.js - an IV read whose CP (or HP) could not be read, or whose CP is clipped, is applied to a roster row when EXACTLY ONE row fits,
 * never on a guess. On the real method source and the real mechanics data (stubbed fake contexts, guarded: `typeof` + fallback).
 *   T1 no CP: the one row of the species with the read HP and a CP among the reader's candidates takes the IVs; listed in noCpMatched and in the review as applied
 *   T1b no CP and no candidates: the IVs themselves pick the row (the others do not fit)
 *   T2 two rows fit: nothing applied, nothing guessed (the read stays out of the applied lists)
 *   T3 a manual or measured IV is never overwritten, and such a row is not a candidate (so the other row is the only one)
 *   T4 a read marked conflicting or suspect is not applied through these paths; a clean read in the same import still is
 *   T5 clipped CP: one digit off, and a prefix of a longer CP, when exactly one row of the species + HP fits the IVs; two fitting rows -> unmatched as before
 *   T6 HP missing: the one row of the species with that CP the IVs fit; two such rows, or neither CP nor HP with no candidates -> review
 *   T7 low bar confidence: applied only when CP/HP leave exactly one spread
 *   T8 an exact match still wins and takes its row first
 *   T9 report: rcText shows 'matched without CP' and 'matched approximately' with counts; nothing changes when there are none
 *   T10 normalizeAppraisalItems carries the missing/candidates/suspect flags
 *   T11 a context without the helper (stubbed fake-context tests) behaves as before
 * USAGE: node scripts/test_appraisal_nocp_match.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanicsContext, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');   // SCOUT_SRC: run it on another copy of the source (to prove it fails on the old one)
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
  'readFlagOf(item, re)', 'cpNearRow(readCp, rowCp)', 'noCpPass(bare, left, records, overrides, claimed)', 'rcText(proven, noIv)', 'normalizeAppraisalItems(items)'];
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

// Turtwig 10/11/12: HP 122 at level 37 (CP 1066) and 37.5 (CP 1074): two rows that both fit the same IVs and HP.
const IV = [10, 11, 12], B = m.BASE_STATS[387];
const fitsIv = (cp, hp) => (m.solveIVs(B, cp, hp) || []).some(s => s.atkIV === IV[0] && s.defIV === IV[1] && s.staIV === IV[2]);
const row = (idx, cp, hp, o) => ({ idx, name: 'Turtwig', dex: 387, cp, hp, ...o });
const read = o => ({ name: 'Turtwig', dex: 387, cp: null, hp: 122, atkIV: IV[0], defIV: IV[1], staIV: IV[2], ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [], ...o });
const noCp = o => read({ cpMissing: true, ...o });
const ivsAt = (c, idx) => { const o = c.state.ivOverrides[idx]; return o && [o.atkIV, o.defIV, o.staIV]; };
const total = c => Object.keys(c.state.ivOverrides).length;

guarded('T0', () => {
  t.ok('T0 fixture: 1066/122 and 1074/122 both fit 10/11/12', fitsIv(1066, 122) && fitsIv(1074, 122));
  t.ok('T0 fixture: 1000/122 does not', !fitsIv(1000, 122));
});
guarded('T1', () => {
  const c = mk([row(1, 1066, 122), row(2, 1000, 122), row(3, 350, 70)]);
  const sum = c.mergeAppraisalImport([noCp({ cpCandidates: [1066, 1000] })]);
  t.eq('T1 the one fitting row gets the IVs', ivsAt(c, 1), IV);
  t.eq('T1 no other row is touched', Object.keys(c.state.ivOverrides), ['1']);
  t.eq('T1 summary: applied, listed under noCpMatched with roster CP/HP and IVs', [sum.applied, sum.noCpMatched], [1, [{ name: 'Turtwig', cp: 1066, hp: 122, ivs: IV }]]);
  t.ok('T1 the review has it as applied, with the roster CP', sum._review.some(r => r._status === 'applied' && /matched without CP/.test(r.iv) && /1066/.test(r.iv)), sum._review);
  t.eq('T1 not counted as unmatched', sum.unmatched, 0);
});
guarded('T1b', () => {
  const c = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const sum = c.mergeAppraisalImport([noCp()]);
  t.eq('T1b no candidates: the IV fit picks row 1', [ivsAt(c, 1), total(c), sum.noCpMatched && sum.noCpMatched.length], [IV, 1, 1]);
});
guarded('T2', () => {
  const c = mk([row(1, 1066, 122), row(2, 1074, 122)]);
  const sum = c.mergeAppraisalImport([noCp({ cpCandidates: [1066, 1074] })]);
  t.eq('T2 two rows fit: nothing applied', [total(c), sum.applied, sum.noCpMatched], [0, 0, undefined]);
  const c2 = mk([row(1, 1066, 122), row(2, 1074, 122)]);
  const s2 = c2.mergeAppraisalImport([noCp({ cpCandidates: [1066] })]);
  t.eq('T2 the candidates narrow it to one: applied (control, so the check above is the ambiguity and nothing else)', [ivsAt(c2, 1), total(c2), s2.noCpMatched && s2.noCpMatched.length], [IV, 1, 1]);
});
guarded('T3', () => {
  const manual = { idx: 1, name: 'Turtwig', dex: 387, cp: 1066, hp: 122, atkIV: 1, defIV: 2, staIV: 3, ivManual: true };
  const c = mk([manual, row(2, 1074, 122)]);
  const sum = c.mergeAppraisalImport([noCp()]);
  t.eq('T3 the manual row is not touched and is not a candidate: the other row is the only fit', [c.state.ivOverrides[1], ivsAt(c, 2), sum.noCpMatched && sum.noCpMatched.length], [undefined, IV, 1]);
  const measured = { idx: 1, name: 'Turtwig', dex: 387, cp: 1066, hp: 122, atkIV: 10, defIV: 11, staIV: 12, ivMeasured: true };
  const c2 = mk([measured, row(2, 1074, 122)]);
  c2.mergeAppraisalImport([noCp()]);
  t.eq('T3 a measured row is not taken either', [c2.state.ivOverrides[1], ivsAt(c2, 2)], [undefined, IV]);
  const c3 = mk([manual]);
  const s3 = c3.mergeAppraisalImport([noCp()]);
  t.eq('T3 only a manual row: nothing written', [total(c3), s3.noCpMatched], [0, undefined]);
});
guarded('T4', () => {
  const two = [row(1, 1066, 122), { idx: 2, name: 'Psyduck', dex: 54, cp: 500, hp: 80 }];
  const ok = { name: 'Psyduck', dex: 54, cp: null, cpMissing: true, hp: 80, ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [] };
  const sp = (m.solveIVs(m.BASE_STATS[54], 500, 80) || [])[0];
  Object.assign(ok, { atkIV: sp.atkIV, defIV: sp.defIV, staIV: sp.staIV });
  const flags = [{ ivConflict: true }, { ivSuspect: true }, { cpSuspect: true }];
  flags.forEach(f => {
    const c = mk(two.map(r => ({ ...r })));
    const sum = c.mergeAppraisalImport([noCp(f), ok]);
    t.eq('T4 ' + Object.keys(f)[0] + ': the Turtwig read is not applied, the clean Psyduck read still is', [ivsAt(c, 1), ivsAt(c, 2), sum.noCpMatched && sum.noCpMatched.map(x => x.name)], [undefined, [sp.atkIV, sp.defIV, sp.staIV], ['Psyduck']]);
  });
  const c = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const sum = c.mergeAppraisalImport([read({ cp: 1056, ivConflict: true }), ok]);
  t.eq('T4 a conflicting clipped read is not applied either', [ivsAt(c, 1), sum.approxMatched], [undefined, undefined]);
});
guarded('T5', () => {
  const c = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const sum = c.mergeAppraisalImport([read({ cp: 1056 })]);
  t.eq('T5 one digit off: the fitting row takes it', [ivsAt(c, 1), sum.applied, sum.unmatched, sum.approxMatched], [IV, 1, 0, [{ name: 'Turtwig', cp: 1066, hp: 122, ivs: IV, readCp: 1056 }]]);
  t.ok('T5 the review row is applied, not unmatched, and says so', sum._review.length === 1 && sum._review[0]._status === 'applied' && /matched approximately/.test(sum._review[0].iv), sum._review);
  const c2 = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const s2 = c2.mergeAppraisalImport([read({ cp: 10 })]);
  t.eq('T5 a prefix (10 for 1066): only 1066 fits the IVs', [ivsAt(c2, 1), s2.approxMatched && s2.approxMatched[0].cp], [IV, 1066]);
  const c3 = mk([row(1, 1066, 122), row(2, 1074, 122)]);
  const s3 = c3.mergeAppraisalImport([read({ cp: 10 })]);
  t.eq('T5 two rows fit the prefix: unmatched as before', [total(c3), s3.unmatched, s3.approxMatched], [0, 1, undefined]);
  const c4 = mk([row(1, 1066, 122, { hp: 130 })]);
  const s4 = c4.mergeAppraisalImport([read({ cp: 1056 })]);
  t.eq('T5 another HP is never matched', [total(c4), s4.unmatched], [0, 1]);
});
guarded('T6', () => {
  const c = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const sum = c.mergeAppraisalImport([read({ cp: 1066, hp: null, hpMissing: true })]);
  t.eq('T6 HP missing: the one row with that CP and fitting IVs', [ivsAt(c, 1), total(c), sum.noCpMatched && sum.noCpMatched.length], [IV, 1, 1]);
  const c2 = mk([row(1, 1066, 122), row(2, 1066, 122)]);
  const s2 = c2.mergeAppraisalImport([read({ cp: 1066, hp: null, hpMissing: true })]);
  t.eq('T6 two rows with that CP: review', [total(c2), s2.noCpMatched], [0, undefined]);
  const c3 = mk([row(1, 1066, 122)]);
  const s3 = c3.mergeAppraisalImport([read({ cp: null, hp: null, hpMissing: true, cpMissing: true })]);
  t.eq('T6 neither CP nor HP and no candidates: never a guess', [total(c3), s3.noCpMatched], [0, undefined]);
  const c4 = mk([row(1, 1066, 122)]);
  const s4 = c4.mergeAppraisalImport([read({ cp: null, hp: null, hpMissing: true, cpMissing: true, cpCandidates: [1066] })]);
  t.eq('T6 neither read, the reader names the CP: applied', [ivsAt(c4, 1), s4.noCpMatched && s4.noCpMatched.length], [IV, 1]);
});
guarded('T7', () => {
  const alt = { ivCandidateSets: [[10, 9], [11, 13], [12]] };   // the bars allow 10/11/12 and 9/13/12, and CP/HP fit both (1066 / 122)
  const spreads = mk([]).unsureSpreadChoices ? mk([]).unsureSpreadChoices(row(1, 1066, 122), { cp: 1066, hp: 122, atkIV: 10, defIV: 11, staIV: 12, ...alt }).length : -1;
  t.ok('T7 fixture: CP/HP leave two spreads for that low read', spreads === 2, spreads);
  const c = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const s = c.mergeAppraisalImport([noCp({ barConfidence: 'low', cpCandidates: [1066], ...alt })]);
  t.eq('T7 low confidence, two spreads fit: not applied', [total(c), s.noCpMatched], [0, undefined]);
  const c2 = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const s2 = c2.mergeAppraisalImport([noCp({ barConfidence: 'low', cpCandidates: [1066] })]);
  t.eq('T7 low confidence, CP/HP leave exactly one spread: applied, as on the exact path', [ivsAt(c2, 1), s2.noCpMatched && s2.noCpMatched.length], [IV, 1]);
});
guarded('T8', () => {
  const c = mk([row(1, 1066, 122), row(2, 1074, 122)]);
  const sum = c.mergeAppraisalImport([noCp({ cpCandidates: [1066, 1074] }), read({ cp: 1066 })]);
  t.eq('T8 the exact read takes row 1; the no-CP read then has one row left (row 2)', [ivsAt(c, 1), ivsAt(c, 2), sum.applied], [IV, IV, 2]);
});
guarded('T9', () => {
  const noIv = { rows: [], counts: { appraisal: 0, manual: 0, estimated: 0, none: 0 }, total: 0 };
  const c = mk([]);
  const plain = c.rcText([], noIv);
  t.ok('T9 no groups saved: the report has no new lines', !/Matched/.test(plain), plain);
  c.state.rcMatched = { noCp: [{ name: 'Turtwig', cp: 1066, hp: 122, ivs: IV }], approx: [{ name: 'Sableye', cp: 552, hp: 80, ivs: [1, 2, 3], readCp: 55 }, { name: 'Litwick', cp: 110, hp: 40, ivs: [4, 5, 6], readCp: 11 }] };
  const txt = c.rcText([], noIv);
  t.ok('T9 matched without CP: count and row', /A2\. Matched without CP: 1\n- Turtwig CP 1066 HP 122 IV 10\/11\/12/.test(txt), txt);
  t.ok('T9 matched approximately: count and rows with the read CP', /A3\. Matched approximately: 2\n- Sableye CP 552 HP 80 IV 1\/2\/3 \(read CP 55\)\n- Litwick CP 110 HP 40 IV 4\/5\/6 \(read CP 11\)/.test(txt), txt);
  t.ok('T9 part B is still there after them', txt.indexOf('B. Roster rows') > txt.indexOf('A3.'), txt);
});
guarded('T10', () => {
  const c = mk([row(1, 1066, 122)]);
  const out = c.normalizeAppraisalItems([{ name: 'Turtwig', cp: null, hp: 122, atkIV: 10, defIV: 11, staIV: 12, cpMissing: true, hpMissing: false, cpCandidates: [1066, 1074], ivSuspect: true }, { name: 'Turtwig', cp: 1066, hp: 122 }]);
  t.eq('T10 the flags that are set are carried (cp stays null)', [out[0].cp, out[0].cpMissing, out[0].cpCandidates, out[0].ivSuspect, 'hpMissing' in out[0]], [null, true, [1066, 1074], true, false]);
  t.eq('T10 a plain read gains no keys', Object.keys(out[1]).filter(k => /Missing|Candidates|Suspect/.test(k)), []);
});
guarded('T11', () => {
  const c = mk([row(1, 1066, 122)], ['noCpPass', 'readFlagOf', 'cpNearRow', 'ivsOf']);
  const sum = c.mergeAppraisalImport([noCp({ cpCandidates: [1066] }), read({ cp: 1056 })]);
  t.eq('T11 no helper: the no-CP read is ignored and the clipped one is unmatched, as before', [sum.applied, sum.unmatched, total(c)], [0, 1, 0]);
  const c2 = mk([row(1, 1066, 122), row(2, 1000, 122)], ['ivsOf']);
  const s2 = c2.mergeAppraisalImport([noCp({ cpCandidates: [1066] })]);
  t.eq('T11 no ivsOf: the helper falls back to the three IV fields', [ivsAt(c2, 1), s2.noCpMatched && s2.noCpMatched.length], [IV, 1]);
});
t.exit();
