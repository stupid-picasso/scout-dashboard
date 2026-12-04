#!/usr/bin/env node
/**
 * test_appraisal_loose_match.js - the IV import no longer drops a Pokemon for a one-digit read error, and no longer asks about a
 * spread CP/HP already settles. On the real method source of Scout Dashboard.dc.html and the real mechanics data.
 *   T1 approxAppraisalMatch: a CP that lost its last digit (Turtwig 64 / 95 for 648 / 95) and an HP off by one match their roster row, only when
 *      exactly one unclaimed row of the species fits
 *   T2 mergeAppraisalImport applies such a read to that row (written under the row's idx, listed as a near match), counted in summary.approx
 *   T3 two rows that fit -> nothing is guessed (unmatched); a row an exact read owns is never taken by a loose one
 *   T4 an unsure bar read whose CP/HP + stars leave ONE spread is applied (summary.autoPicked); two choices still wait for the owner
 *   T5 a context without the new helper (stubbed fake-context tests) still imports exact reads
 * USAGE: node scripts/test_appraisal_loose_match.js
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
  'reviewRow(rec, item, iv, count)', 'solveAndApplyAppraisal(rec, item, hint, overrides)'];
function mk(roster, withHelper) {
  const ctx = { mechanics: m, state: { ivOverrides: {}, roster: [], addedPokemon: [] }, effectiveRosterForMatch: () => roster,
    isShadow: () => false, littleCupEligible: () => false, knownSpread: () => null,
    bakeOverridesIntoRecords: o => ({ overrides: o, roster: [], addedPokemon: [] }),
    setState: function (u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); }, pushCloud: () => {}, recordDistinguisher: () => '' };
  METHODS.concat(withHelper === false ? [] : ['approxAppraisalMatch(item, records, claimed)']).forEach(sig => {
    if (!SRC.includes('\n  ' + sig + ' {')) return;   // old source: the checks below fail instead of crashing
    const n = sig.slice(0, sig.indexOf('(')), a = sig.slice(sig.indexOf('(') + 1, -1);
    ctx[n] = new Function(...a.split(', '), body(sig + ' {')).bind(ctx);
  });
  return ctx;
}
// A spread that really gives Turtwig 648 / 95, from the game's own solver.
const turt = m.solveIVs(m.BASE_STATS[387], 648, 95)[0];
const measured = (o) => ({ name: 'Turtwig', dex: 387, atkIV: turt.atkIV, defIV: turt.defIV, staIV: turt.staIV, ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [], ...o });

const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };

guarded('T1', () => {
  const ctx = mk([]);
  const fn = ctx.approxAppraisalMatch;
  t.ok('T1 the helper exists', typeof fn === 'function');
  if (typeof fn !== 'function') return;
  const rows = [{ idx: 1, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }, { idx: 2, name: 'Psyduck', dex: 54, cp: 797, hp: 102 }];
  t.eq('T1 CP lost its last digit (64 for 648)', fn({ name: 'Turtwig', cp: 64, hp: 95 }, rows, new Set()).map(r => r.idx), [1]);
  t.eq('T1 HP off by one (CP exact)', fn({ name: 'Turtwig', cp: 648, hp: 94 }, rows, new Set()).map(r => r.idx), [1]);
  t.eq('T1 another species never matches', fn({ name: 'Turtwig', cp: 79, hp: 102 }, rows, new Set()), []);
  t.eq('T1 an HP two off is not a near match', fn({ name: 'Turtwig', cp: 648, hp: 93 }, rows, new Set()), []);
  t.eq('T1 a claimed row is skipped', fn({ name: 'Turtwig', cp: 64, hp: 95 }, rows, new Set([1])), []);
  const two = rows.concat([{ idx: 3, name: 'Turtwig', dex: 387, cp: 641, hp: 95 }]);
  t.eq('T1 two rows fit: no match, nothing guessed', fn({ name: 'Turtwig', cp: 64, hp: 95 }, two, new Set()), []);
});

guarded('T2', () => {
  const roster = [{ idx: 1, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }];
  const ctx = mk(roster);
  const sum = ctx.mergeAppraisalImport([measured({ cp: 64, hp: 95 })]);
  t.eq('T2 applied / approx / unmatched', [sum.applied, sum.approx, sum.unmatched], [1, 1, 0]);
  const o = ctx.state.ivOverrides[1];
  t.ok('T2 the spread is written under the roster row', !!o && o.atkIV === turt.atkIV && o.defIV === turt.defIV && o.staIV === turt.staIV, JSON.stringify(o && [o.atkIV, o.defIV, o.staIV]));
  t.ok('T2 the review row says it was a near match', /matched to 648/.test(String(sum._review[0].iv)), sum._review[0].iv);
});

guarded('T3', () => {
  const two = [{ idx: 1, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }, { idx: 2, name: 'Turtwig', dex: 387, cp: 641, hp: 95 }];
  const s1 = mk(two).mergeAppraisalImport([measured({ cp: 64, hp: 95 })]);
  t.eq('T3 two candidates: unmatched, not applied', [s1.applied, s1.unmatched], [0, 1]);
  const roster = [{ idx: 1, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }];
  const ctx = mk(roster);
  const s2 = ctx.mergeAppraisalImport([measured({ cp: 648, hp: 95 }), measured({ cp: 64, hp: 95 })]);
  t.eq('T3 the exact read owns the row; the loose one does not take it', [s2.applied, s2.approx || 0, s2.unmatched], [1, 0, 1]);
});

guarded('T4', () => {
  const roster = [{ idx: 7, name: 'Skarmory', dex: 227, cp: 1204, hp: 106 }];
  const row = { name: 'Skarmory', dex: 227, cp: 1204, hp: 106, atkIV: 15, defIV: 15, staIV: 15, ivSource: 'bar-measure', barDrift: 0.0,
    barConfidence: 'low', ivConflict: true, ivCandidateSets: [[9, 15], [15], [11, 15]], maxed: [] };
  const two = mk(roster).mergeAppraisalImport([row]);
  t.eq('T4 two spreads fit: still waits for the owner', [two.applied, two.unsure, two.autoPicked || 0], [0, 1, 0]);
  const ctx = mk(roster);
  const one = ctx.mergeAppraisalImport([{ ...row, stars: 2 }]);
  t.eq('T4 a 2-star badge leaves only 9/15/11: applied', [one.applied, one.unsure, one.autoPicked], [1, 0, 1]);
  const o = ctx.state.ivOverrides[7];
  t.eq('T4 the spread written', o && [o.atkIV, o.defIV, o.staIV], [9, 15, 11]);
});

guarded('T5', () => {
  const roster = [{ idx: 1, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }];
  const ctx = mk(roster, false);
  delete ctx.approxAppraisalMatch;
  const sum = ctx.mergeAppraisalImport([measured({ cp: 648, hp: 95 })]);
  t.eq('T5 no helper in the context: an exact read still applies', [sum.applied, sum.unmatched], [1, 0]);
});

t.exit();
