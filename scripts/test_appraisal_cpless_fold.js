#!/usr/bin/env node
/**
 * test_appraisal_cpless_fold.js - an IV read of a Pokemon whose roster row has no CP (a detail-run row: name, HP, moves, weight) fills that
 * row's CP and IVs instead of landing in _ivOnly and being added a second time. On the real method source and the real mechanics data.
 *   T1 cpLessMatch: one CP-less row with this HP and species -> it; two -> none; a claimed row, other HP, other species, a row with a CP -> none
 *   T2 the unique CP-less row gets the IVs and cp (written under its idx, moves/weight untouched), summary.folded = 1, not in _ivOnly
 *   T3 two CP-less candidates -> unchanged: unmatched, goes to _ivOnly, nothing written
 *   T4 an exact match still wins over a CP-less row (and the summary has no folded key)
 *   T5 a CP-less row is claimed once: two reads of the same HP fold one, the other is unmatched
 *   T6 a CP/HP impossible for the species is not folded
 *   T8 Noivern: a misread duplicate sighting (2876, same HP + IVs as the CP 2856 row) is neither folded into the CP-less row nor added as a new Pokemon,
 *      also when the exact read of the other row comes later in the same import
 *   T9 a read flagged cpSuspect / ivSuspect, or whose CP the species cannot reach with those IVs and HP, is not folded
 *   T7 a context without the helper (stubbed fake-context tests) behaves as before
 * USAGE: node scripts/test_appraisal_cpless_fold.js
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
  'reviewRow(rec, item, iv, count)', 'solveAndApplyAppraisal(rec, item, hint, overrides)', 'approxAppraisalMatch(item, records, claimed)', 'ivOnlyCandidate(item)',
  'cpLessMatch(item, records, claimed)', 'ivDuplicatesRow(item, records, overrides)', 'cpFoldSound(item)'];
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
const bare = (idx, o) => ({ idx, name: 'Turtwig', dex: 387, cp: null, hp: 95, weight: 10.2, fast: 'Tackle', ...o });

guarded('T1', () => {
  const fn = mk([]).cpLessMatch;
  t.ok('T1 the helper exists', typeof fn === 'function');
  if (typeof fn !== 'function') return;
  const item = { name: 'Turtwig', cp: 648, hp: 95 };
  t.eq('T1 one CP-less row of the species and HP', fn(item, [bare(1), bare(2, { hp: 90 }), bare(3, { name: 'Psyduck', dex: 54 }), bare(4, { cp: 500 })], new Set()).map(r => r.idx), [1]);
  t.eq('T1 two candidates: none, nothing guessed', fn(item, [bare(1), bare(2)], new Set()), []);
  t.eq('T1 a claimed row is skipped', fn(item, [bare(1)], new Set([1])), []);
  t.eq('T1 a row that has a CP is never taken', fn(item, [bare(1, { cp: 500 })], new Set()), []);
});
guarded('T2', () => {
  const c = mk([bare(1), { idx: 2, name: 'Psyduck', dex: 54, cp: 500, hp: 80 }]);
  const sum = c.mergeAppraisalImport([read({ cp: 648, hp: 95 })]);
  t.eq('T2 applied / unmatched / folded', [sum.applied, sum.unmatched, sum.folded], [1, 0, 1]);
  t.eq('T2 not added as a new row', sum._ivOnly, undefined);
  const o = c.state.ivOverrides[1];
  t.ok('T2 CP and IVs are written under the CP-less row', !!o && o.cp === 648 && o.atkIV === turt.atkIV && o.defIV === turt.defIV && o.staIV === turt.staIV, JSON.stringify(o));
  t.ok('T2 nothing is written that would drop its moves or weight', !!o && !('weight' in o) && !('fast' in o) && !('hp' in o));
  t.ok('T2 the review row says the CP was filled in', /CP filled in/.test(String(sum._review[0].iv)), sum._review[0].iv);
});
guarded('T3', () => {
  const c = mk([bare(1), bare(2)]);
  const sum = c.mergeAppraisalImport([read({ cp: 648, hp: 95 })]);
  t.eq('T3 two candidates: unmatched, still an IV-only candidate', [sum.applied, sum.unmatched, (sum._ivOnly || []).length, sum.folded], [0, 1, 1, undefined]);
  t.eq('T3 nothing written', Object.keys(c.state.ivOverrides), []);
});
guarded('T4', () => {
  const c = mk([bare(1), { idx: 2, name: 'Turtwig', dex: 387, cp: 648, hp: 95 }]);
  const sum = c.mergeAppraisalImport([read({ cp: 648, hp: 95 })]);
  t.eq('T4 exact match wins; no folded key in the summary', [sum.applied, 'folded' in sum, Object.keys(c.state.ivOverrides)], [1, false, ['2']]);
});
guarded('T5', () => {
  const c = mk([bare(1)]);
  const sum = c.mergeAppraisalImport([read({ cp: 648, hp: 95 }), read({ cp: 641, hp: 95 })]);
  t.eq('T5 one row, claimed once', [sum.applied, sum.unmatched, sum.folded], [1, 1, 1]);
});
guarded('T6', () => {
  const c = mk([bare(1)]);
  const sum = c.mergeAppraisalImport([read({ cp: 64, hp: 95 })]);
  t.eq('T6 impossible CP/HP (64 / 95) is not folded', [sum.applied, sum.unmatched, sum.folded, Object.keys(c.state.ivOverrides)], [0, 1, undefined, []]);
});
guarded('T7', () => {
  const c = mk([bare(1)], ['cpLessMatch']);
  const sum = c.mergeAppraisalImport([read({ cp: 648, hp: 95 })]);
  t.eq('T7 no helper: unmatched as before, import still runs', [sum.applied, sum.unmatched, sum.folded], [0, 1, undefined]);
});
const nv = o => ({ name: 'Noivern', dex: 715, ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [], atkIV: 15, defIV: 15, staIV: 13, hp: 169, ...o });
guarded('T8', () => {
  const sp = m.solveIVs(m.BASE_STATS[715], 2856, 169).filter(x => x.atkIV === 15 && x.defIV === 15 && x.staIV === 13);
  t.ok('T8 fixture: Noivern 2856 / 169 is a real 15/15/13', sp.length > 0);
  const roster = () => [{ idx: 1, name: 'Noivern', dex: 715, cp: 2856, hp: 169, atkIV: 15, defIV: 15, staIV: 13 }, { idx: 2, name: 'Noivern', dex: 715, cp: null, hp: 169, weight: 139.93, fast: 'Bite' }];
  const c = mk(roster());
  const sum = c.mergeAppraisalImport([nv({ cp: 2876 })]);
  t.eq('T8 not folded, not added', [sum.folded, sum._ivOnly, c.state.ivOverrides[2]], [undefined, undefined, undefined]);
  const c2 = mk(roster());
  const s2 = c2.mergeAppraisalImport([nv({ cp: 2876 }), nv({ cp: 2856 })]);
  t.eq('T8 the exact read comes later in the same import: still not folded, not added', [s2.folded, s2._ivOnly, c2.state.ivOverrides[2]], [undefined, undefined, undefined]);
  t.eq('T8 the exact read still applies', s2.applied, 1);
  const c3 = mk([{ idx: 1, name: 'Noivern', dex: 715, cp: 2856, hp: 169 }]);   // the row has no IVs on file yet
  const s3 = c3.mergeAppraisalImport([nv({ cp: 2856 }), nv({ cp: 2876 })]);
  t.eq('T8 no CP-less row either: the duplicate is not added', s3._ivOnly, undefined);
});
guarded('T9', () => {
  const bareN = () => [{ idx: 2, name: 'Noivern', dex: 715, cp: null, hp: 169 }];
  const sp = m.solveIVs(m.BASE_STATS[715], 2876, 169).filter(x => x.atkIV === 15 && x.defIV === 15 && x.staIV === 13);
  t.ok('T9 fixture: 2876 / 169 is not reachable with 15/15/13', sp.length === 0);
  const a = mk(bareN()).mergeAppraisalImport([nv({ cp: 2876 })]);
  t.eq('T9 an unreachable CP is not folded (the row is not given a wrong CP)', [a.folded, a.applied], [undefined, 0]);
  const b = mk(bareN()).mergeAppraisalImport([nv({ cp: 2138, atkIV: 14, defIV: 13, staIV: 13, cpSuspect: true })]);
  t.eq('T9 cpSuspect is not folded', b.folded, undefined);
  const real = m.solveIVs(m.BASE_STATS[715], 2856, 169)[0];
  const d = mk(bareN()).mergeAppraisalImport([nv({ cp: 2856, atkIV: real.atkIV, defIV: real.defIV, staIV: real.staIV })]);
  t.eq('T9 a reachable CP with those IVs and HP folds', d.folded, 1);
});
t.exit();
