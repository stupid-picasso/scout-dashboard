#!/usr/bin/env node
/**
 * test_appraisal_nocp_route.js - the reader flags a read whose CP/HP fits none of its own IVs (a CP clipped or one digit off) as suspect; that flag must not keep such a read
 * from the roster row it clips, and such a read must not become a new roster row beside the row it clips. (Found on the owner's import: Noivern CP 2838 vs the row's 2828.)
 *   R1 a suspect clipped read (one digit off, or a prefix) takes the one open row of the species + HP whose CP/HP the IVs fit; listed in approxMatched; not added as new
 *   R1b a conflicting read is still never applied through this path; two fitting rows still nothing
 *   R2 a suspect or low-confidence read that matches no open row but is a digit off a row of the species + HP (any IVs) is not added as a new Pokemon
 *   R3 controls: a clean high-confidence read, or one with no near row, is still added as before
 *   R4 a context without the helper (stubbed fake-context tests) behaves as before
 * USAGE: node scripts/test_appraisal_nocp_route.js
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
  'readFlagOf(item, re)', 'cpNearRow(readCp, rowCp)', 'clippedOfRow(item, records)', 'noCpPass(bare, left, records, overrides, claimed)', 'rcText(proven, noIv)', 'normalizeAppraisalItems(items)'];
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

// Turtwig 10/11/12 fits 1066/122; a read of 1056 is one digit off.
const IV = [10, 11, 12];
const row = (idx, cp, hp, o) => ({ idx, name: 'Turtwig', dex: 387, cp, hp, ...o });
const read = o => ({ name: 'Turtwig', dex: 387, cp: 1056, hp: 122, atkIV: IV[0], defIV: IV[1], staIV: IV[2], ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [], ...o });
const ivsAt = (c, idx) => { const o = c.state.ivOverrides[idx]; return o && [o.atkIV, o.defIV, o.staIV]; };
const closed = idx => row(idx, 1066, 122, { atkIV: 1, defIV: 2, staIV: 3, ivMeasured: true });
const SUSPECT = { ivSuspect: true };

guarded('R0', () => {
  t.ok('R0 fixture: 1066/122 fits 10/11/12, 1056/122 does not', (m.solveIVs(m.BASE_STATS[387], 1066, 122) || []).some(s => s.atkIV === 10 && s.defIV === 11 && s.staIV === 12)
    && !(m.solveIVs(m.BASE_STATS[387], 1056, 122) || []).some(s => s.atkIV === 10 && s.defIV === 11 && s.staIV === 12));
});
guarded('R1', () => {
  const c = mk([row(1, 1066, 122), row(2, 1000, 122)]);
  const sum = c.mergeAppraisalImport([read(SUSPECT)]);
  t.eq('R1 the suspect one-digit-off read is applied to the one fitting row', [ivsAt(c, 1), ivsAt(c, 2), sum.applied, sum.unmatched], [IV, undefined, 1, 0]);
  t.eq('R1 listed under approxMatched, not added as a new Pokemon', [sum.approxMatched && sum.approxMatched.map(x => x.readCp), sum._ivOnly], [[1056], undefined]);
  const c2 = mk([row(1, 1066, 122)]);
  const s2 = c2.mergeAppraisalImport([read({ cp: 106, ...SUSPECT })]);
  t.eq('R1 a suspect prefix (106 for 1066) is applied too', [ivsAt(c2, 1), s2.applied, s2._ivOnly], [IV, 1, undefined]);
  const c3 = mk([row(1, 1066, 122)]);
  const s3 = c3.mergeAppraisalImport([read({ cpSuspect: true })]);
  t.eq('R1 a cp-suspect read as well', [ivsAt(c3, 1), s3.applied], [IV, 1]);
});
guarded('R1b', () => {
  const c = mk([row(1, 1066, 122)]);
  const sum = c.mergeAppraisalImport([read({ ivConflict: true, ...SUSPECT })]);
  t.eq('R1b a conflicting read is not applied', [ivsAt(c, 1), sum.approxMatched], [undefined, undefined]);
  const c2 = mk([row(1, 1066, 122), row(2, 1066, 122)]);
  const s2 = c2.mergeAppraisalImport([read(SUSPECT)]);
  t.eq('R1b two fitting rows: nothing applied', [c2.state.ivOverrides[1], c2.state.ivOverrides[2], s2.applied], [undefined, undefined, 0]);
});
guarded('R2', () => {
  const c = mk([closed(1)]);
  const sum = c.mergeAppraisalImport([read(SUSPECT)]);
  t.eq('R2 a suspect read a digit off a row that already has IVs is not added as a new Pokemon', [sum._ivOnly, sum.unmatched, sum.applied], [undefined, 1, 0]);
  const c2 = mk([closed(1)]);
  const s2 = c2.mergeAppraisalImport([read({ barConfidence: 'low' })]);
  t.eq('R2 nor a low-confidence one', [s2._ivOnly, s2.unmatched], [undefined, 1]);
});
guarded('R3', () => {
  const c = mk([closed(1)]);
  const sum = c.mergeAppraisalImport([read()]);
  t.eq('R3 control: a clean high-confidence read of a different CP is still an IV-only add', [(sum._ivOnly || []).length], [1]);
  const c2 = mk([row(1, 777, 80)]);
  const s2 = c2.mergeAppraisalImport([read(SUSPECT)]);
  t.eq('R3 control: a suspect read with no near row is still an IV-only add', [(s2._ivOnly || []).length], [1]);
});
guarded('R4', () => {
  const c = mk([closed(1)], ['clippedOfRow']);
  const sum = c.mergeAppraisalImport([read(SUSPECT)]);
  t.eq('R4 no helper: added as before', [(sum._ivOnly || []).length], [1]);
});
t.exit();
