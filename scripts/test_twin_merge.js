#!/usr/bin/env node
/**
 * test_twin_merge.js - twin merge: an IV read that matched no row is the same Pokemon as a detail row without a measured IV when the CP is
 * missing or one digit off. On the real method source of Scout Dashboard.dc.html and the real mechanics data; fixtures are the owner's
 * reconciliation report (Kingdra, Corviknight, Espurr, Pawniard, Dusknoir, Jolteon, Noivern, Sharpedo, Moltres and the rows the IV import added).
 *   T1 twinPairs on the report: all nine twins found, each with the right CP decision, the IV-video duplicates named, the added-without-IV rows listed
 *   T2 one-digit rule: substitution, transposition, dropped digit (both ways) fit; two digits, other HP, other species do not; exact CP is not a twin
 *   T3 unique both ways: two rows for one read, or two reads for one row, pair nothing
 *   T4 arithmetic: spreads that fit neither CP are refused; the row CP is kept when it fits, replaced only when the read CP is the one that fits
 *   T5 rows that are never candidates: measured, owner-set IV, and rows the saved report says the IV video added
 *   T6 twinApply: IVs and CP fixes land on the detail row, only bare IV-video rows (named by the saved report) are retired, no detail row is ever removed, the line reads right
 *   T7 twinMerge takes the snapshot before it changes anything
 *   T8 twinFind previews and applies nothing; wiring: the IV-only add path and the records are unchanged (the import goldens pin them), the template and vals are there
 *   T9 a context without ivsOf / baseStatCandidates (stubbed fake-context tests) gives the same pairs; twinVals has a guarded fallback in the render vals
 * USAGE: node scripts/test_twin_merge.js
 * IMPORT_SRC=<path> points it at another copy of the source (used to prove the tests fail on the old one).
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.IMPORT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker(), eq = t.eq, ok = t.ok;
function method(name) {
  const re = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!re) return null;
  const open = re.index + re[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...re[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const REAL = ['twinPairs', 'twinReads', 'twinText', 'twinFind', 'twinMerge', 'twinApply', 'twinVals', 'ivsOf', 'baseStatCandidates', 'applyMeasuredIv',
  'appraisalHintFromItem', 'spreadFitsStars', 'measuredSpreadOrder', 'reviewRow', 'newRecord', 'addIvOnlyPokemon'];
function mk(roster, o) {
  o = o || {};
  const calls = { order: [], commit: null };
  const ctx = { calls, mechanics: m, state: { ivOverrides: {}, removedIds: [], roster: [], addedPokemon: [], ...(o.state || {}) }, effectiveRosterForMatch: () => roster,
    isShadow: () => false, littleCupEligible: () => false, statusCode: () => '0', maxPatch: () => ({}), emptyLeague: () => ({}),
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    commitBaked(ov, extra) { calls.order.push('commit'); calls.commit = { ov, extra }; },
    autoSnapshot(reason, opts) { calls.order.push('snapshot'); calls.snap = [reason, opts]; return new Promise(r => setTimeout(() => { calls.order.push('snapshot-done'); r(true); }, 5)); },
    mergeVideoImport(rows) { calls.rows = rows; return { inserted: rows.length }; }, mergeAppraisalImport: () => ({ applied: 0 }) };
  REAL.forEach(n => { if (o.skip && o.skip.includes(n)) return; const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const have = c => typeof c.twinPairs === 'function';
const pairs = (roster, reads, o) => { const c = mk(roster, o); return have(c) ? c.twinPairs(roster, reads) : { pairs: [], addedNoIv: [], noIv: [], left: -1, missing: true }; };

// ---- fixtures ----------------------------------------------------------------------------------------------------------------------------
const dexOf = n => m.resolveDexByName(n);
const ivsFor = (name, cp, hp, pick) => { const r = m.solveIVs(m.BASE_STATS[dexOf(name)], cp, hp)[pick || 0]; return [r.atkIV, r.defIV, r.staIV]; };
const someCp = (name, hp) => { for (let c = 10; c < 4500; c++) { const r = m.solveIVs(m.BASE_STATS[dexOf(name)], c, hp); if (r.length) return { cp: c, ivs: [r[0].atkIV, r[0].defIV, r[0].staIV] }; } };
const hpIvs = (name, hp) => { const b = m.BASE_STATS[dexOf(name)]; for (let s = 0; s <= 15; s++) if (m.LEVELS.some(L => m.hpFor(b, s, L) === hp)) return [7, 7, s]; };
let n = 100;
const detail = (name, cp, hp, o) => ({ idx: ++n, name, dex: dexOf(name), form: null, cp, hp, quickMove: 'Bite', chargeMove: 'Crunch', weight: '10.5kg', height: '0.9m', great: {}, ultra: {}, little: {}, ...o });
const added = (name, cp, hp, o) => ({ idx: ++n, name, dex: dexOf(name), form: null, cp, hp, great: {}, ultra: {}, little: {}, ...o });
const read = (name, cp, hp, ivs, o) => ({ name, cp, hp, ivs, added: false, ...o });

const duskCp = someCp('Dusknoir', 114), jolCp = someCp('Jolteon', 92);
const R = {
  kingdra: detail('Kingdra', null, 159), corv: detail('Corviknight', null, 188), espurr: detail('Espurr', null, 103), pawn: detail('Pawniard', null, 38),
  dusk: detail('Dusknoir', null, 114), jol: detail('Jolteon', null, 92), noi: detail('Noivern', 2856, 169), shark: detail('Sharpedo', 1986, 141), molt: detail('Moltres', 1933, 132)
};
const D = {
  kingdra: added('Kingdra', 2655, 155), noi: added('Noivern', 2876, 169), shark: added('Sharpedo', 1936, 141), corv: added('Corviknight', 2444, 188),
  molt: detail('Moltres', 1932, 132, { quickMove: null, chargeMove: null, weight: null, height: null }),   // origin = the saved report says it was added (rows carry no flag: a new field on the record would change the import goldens)
  geo: added('Geodude', 511, 69), poli: added('Poliwag', 401, 73), shup: added('Shuppet', 70, 28), pawn: added('Pawniard', 512, 71), ralts: added('Ralts', 179, 54),
  wool: added('Wooloo', 149, 54), boun: added('Bounsweet', 185, 69), sable: added('Sableye', 829, 90)
};
const IV = { corv: ivsFor('Corviknight', 2444, 188), noi: ivsFor('Noivern', 2856, 169), shark: ivsFor('Sharpedo', 1936, 141, 0), molt: ivsFor('Moltres', 1932, 132, 0) };
const noiRead = ivsFor('Noivern', 2856, 169, 0);
// Sharpedo / Moltres: the spread of the read CP; it must not fit the detail row's CP (1986 / 1933) for the CP fix to be proven
const sharkIv = m.solveIVs(m.BASE_STATS[dexOf('Sharpedo')], 1936, 141).map(r => [r.atkIV, r.defIV, r.staIV]).find(v => !m.solveIVs(m.BASE_STATS[dexOf('Sharpedo')], 1986, 141).some(r => String([r.atkIV, r.defIV, r.staIV]) === String(v)));
const moltIv = m.solveIVs(m.BASE_STATS[dexOf('Moltres')], 1932, 132).map(r => [r.atkIV, r.defIV, r.staIV]).find(v => !m.solveIVs(m.BASE_STATS[dexOf('Moltres')], 1933, 132).some(r => String([r.atkIV, r.defIV, r.staIV]) === String(v)));
const ADDED_NO_IV = ['kingdra', 'geo', 'poli', 'shup', 'pawn', 'ralts', 'wool', 'boun', 'sable'];
const READS = [
  read('Kingdra', 281, 159, ivsFor('Kingdra', 2811, 159, 0)), read('Corviknight', 2444, 188, IV.corv, { added: true }), read('Espurr', 714, 103, ivsFor('Espurr', 714, 103)),
  read('Pawniard', 16, 38, hpIvs('Pawniard', 38)), read('Dusknoir', duskCp.cp, 114, duskCp.ivs), read('Jolteon', jolCp.cp, 92, jolCp.ivs),
  read('Noivern', 2876, 169, noiRead, { added: true }), read('Sharpedo', 1936, 141, sharkIv, { added: true }), read('Moltres', 1932, 132, moltIv, { added: true }),
  ...ADDED_NO_IV.map(k => read(D[k].name, D[k].cp, D[k].hp, null, { added: true }))
];
const roster = () => [...Object.values(R), ...Object.values(D), detail('Lapras', 2000, 150, { ivMeasured: true, atkIV: 10, defIV: 10, staIV: 10 })].map(p => ({ ...p }));

guarded('T1', () => {
  const c = mk([]); ok('T1 the helper exists', have(c));
  const rr = roster(), r = pairs(rr, READS);
  const by = x => r.pairs.find(p => p.idx === x.idx) || {};
  eq('T1 nine twins', r.pairs.length, 9);
  eq('T1 Kingdra: read CP 281 is a truncation no spread reaches, CP stays blank', [by(R.kingdra).weak, by(R.kingdra).cpFix], [true, null]);
  eq('T1 Corviknight null -> 2444', by(R.corv).cpFix, 2444);
  eq('T1 Espurr null -> 714', by(R.espurr).cpFix, 714);
  eq('T1 Pawniard null / 16: weak, HP checked', [by(R.pawn).weak, by(R.pawn).cpFix], [true, null]);
  eq('T1 Dusknoir and Jolteon take the read CP', [by(R.dusk).cpFix, by(R.jol).cpFix], [duskCp.cp, jolCp.cp]);
  eq('T1 Noivern 2856 keeps its CP (the IVs reach it), 2876 is not taken', [by(R.noi).cpFix, by(R.noi).rowCp, by(R.noi).readCp], [null, 2856, 2876]);
  eq('T1 Sharpedo 1986 -> 1936 (only the read CP fits the IVs)', by(R.shark).cpFix, 1936);
  eq('T1 Moltres 1933 -> 1932', by(R.molt).cpFix, 1932);
  eq('T1 duplicates named: the rows the saved report says the IV import added', [by(R.corv).dupIdx, by(R.noi).dupIdx, by(R.shark).dupIdx, by(R.molt).dupIdx], [D.corv.idx, D.noi.idx, D.shark.idx, D.molt.idx]);
  eq('T1 Kingdra/Espurr/Pawniard/Dusknoir/Jolteon have no duplicate row', [R.kingdra, R.espurr, R.pawn, R.dusk, R.jol].map(x => by(x).dupIdx), [null, null, null, null, null]);
  eq('T1 added, no IV applied: the nine that stay', r.addedNoIv.map(x => x.name + ' ' + x.cp).sort(), ADDED_NO_IV.map(k => D[k].name + ' ' + D[k].cp).sort());
  eq('T1 rows left without IV: 22 rows without a measured IV, 9 paired, 4 retired', r.left, 9);
  ok('T1 no detail row is ever a duplicate', r.pairs.every(p => !Object.values(R).some(x => x.idx === p.dupIdx)));
});

guarded('T2', () => {
  const one = (rowCp, readCp, hp, rowHp, name2) => { const row = detail('Noivern', rowCp, rowHp == null ? 169 : rowHp); return pairs([row], [read(name2 || 'Noivern', readCp, hp == null ? 169 : hp, [15, 15, 13])]).pairs.length; };
  eq('T2 substitution 2856 / 2876', one(2856, 2876), 1);
  eq('T2 transposition 2856 / 2586', one(2856, 2586), 1);
  eq('T2 dropped digit, read shorter (IV CP truncated) 2856 / 285', one(2856, 285), 1);
  eq('T2 dropped digit, read longer 285 / 2856', one(285, 2856), 1);
  eq('T2 dropped first digit 2856 / 856', one(2856, 856), 1);
  eq('T2 two digits off', one(2856, 2979), 0);
  eq('T2 swap of two digits that are not neighbours', one(2856, 6852), 0);
  eq('T2 an exact CP is not a twin (the normal match owns it)', one(2856, 2856), 0);
  eq('T2 a different HP', one(2856, 2876, 170), 0);
  eq('T2 a different species', one(2856, 2876, 169, null, 'Sharpedo'), 0);
  eq('T2 a CP-less row takes any CP', one(null, 99), 1);
});

guarded('T3', () => {
  const a = detail('Kingdra', null, 159), b = detail('Kingdra', null, 159);
  eq('T3 control: one row and one read pair', pairs([a], [read('Kingdra', 281, 159, [15, 15, 15])]).pairs.length, 1);
  eq('T3 two rows for one read: nothing', pairs([a, b], [read('Kingdra', 281, 159, [15, 15, 15])]).pairs.length, 0);
  eq('T3 two reads for one row: nothing', pairs([a], [read('Kingdra', 281, 159, [15, 15, 15]), read('Kingdra', 2811, 159, [15, 15, 15])]).pairs.length, 0);
  eq('T3 a CP-less row and a one-digit row for one read: nothing', pairs([a, detail('Noivern', 2856, 169), detail('Noivern', null, 169)], [read('Noivern', 2876, 169, [15, 15, 13])]).pairs.length, 0);
  eq('T3 a read without IVs also counts as a candidate for the row', pairs([a], [read('Kingdra', 281, 159, [15, 15, 15]), read('Kingdra', 28, 159, null)]).pairs.length, 0);
});

guarded('T4', () => {
  const noi = detail('Noivern', 2856, 169);
  eq('T4 spread reaches the row CP: kept', (pairs([noi], [read('Noivern', 2876, 169, ivsFor('Noivern', 2856, 169, 0))]).pairs[0] || {}).cpFix, null);
  const bad = [0, 0, 0];
  eq('T4 a spread neither CP can have: refused', pairs([noi], [read('Noivern', 2876, 169, bad)]).pairs.length, 0);
  eq('T4 spread of the read CP only: the CP is fixed', (pairs([noi], [read('Noivern', 2876, 169, ivsFor('Noivern', 2876, 169, 0))]).pairs[0] || {}).cpFix, 2876);
  eq('T4 IV outside 0-15 / not three numbers: refused', [[16, 0, 0], [1, 2], null].map(v => pairs([noi], [read('Noivern', 2876, 169, v)]).pairs.length), [0, 0, 0]);
  eq('T4 CP-less row, a spread the HP cannot give: refused', pairs([detail('Pawniard', null, 38)], [read('Pawniard', 16, 38, [15, 15, 0])]).pairs.length + pairs([detail('Pawniard', null, 38)], [read('Pawniard', 16, 38, [0, 0, 15])]).pairs.length, 0);
});

guarded('T5', () => {
  const rd = [read('Noivern', 2876, 169, noiRead)];
  eq('T5 a row with a measured IV is not a candidate', pairs([detail('Noivern', 2856, 169, { ivMeasured: true, atkIV: noiRead[0], defIV: noiRead[1], staIV: noiRead[2] })], rd).pairs.length, 0);
  eq('T5 an owner-set IV is not touched', pairs([detail('Noivern', 2856, 169, { ivManual: true, ivMeasured: true, atkIV: 1, defIV: 1, staIV: 1 })], rd).pairs.length, 0);
  eq('T5 an estimated spread is replaced by the measurement', pairs([detail('Noivern', 2856, 169, { atkIV: 1, defIV: 1, staIV: 1 })], rd).pairs.length, 1);
  eq('T5 a row the IV video added (saved report) is never the detail row', pairs([added('Noivern', 2856, 169)], [...rd, read('Noivern', 2856, 169, null, { added: true })]).pairs.length, 0);
  const dupWithMoves = added('Noivern', 2876, 169, { quickMove: 'Bite' }), d = detail('Noivern', 2856, 169);
  eq('T5 a duplicate row that carries moves is not retired', pairs([d, dupWithMoves], [read('Noivern', 2876, 169, noiRead, { added: true })]).pairs.map(p => p.dupIdx), [null]);
  const dupCandy = added('Noivern', 2876, 169, { candy: 12 });
  eq('T5 nor one with candy data', pairs([d, dupCandy], [read('Noivern', 2876, 169, noiRead, { added: true })]).pairs.map(p => p.dupIdx), [null]);
  const same = detail('Noivern', 2876, 169, { quickMove: null, chargeMove: null, weight: null, height: null });
  eq('T5 a bare row with no flag and no saved "added" is not retired', pairs([d, same], [read('Noivern', 2876, 169, noiRead)]).pairs.map(p => p.dupIdx), [null]);
});

const applied = (rr, reads) => {
  const c = mk(rr, { state: { rcProvenList: reads } });
  if (typeof c.twinApply === 'function') c.twinApply();
  return c;
};
guarded('T6', () => {
  const rr = roster(), c = applied(rr, READS), com = c.calls.commit;
  ok('T6 twinApply committed', !!com);
  if (!com) return;
  const ov = com.ov, rm = com.extra.removedIds;
  eq('T6 retired: exactly the four bare IV-video duplicates', rm.slice().sort(), [D.corv.idx, D.noi.idx, D.shark.idx, D.molt.idx].sort());
  ok('T6 no detail row retired', Object.values(R).every(x => !rm.includes(x.idx)));
  eq('T6 Corviknight gets CP 2444 and the measured IV', [ov[R.corv.idx].cp, ov[R.corv.idx].ivMeasured, [ov[R.corv.idx].atkIV, ov[R.corv.idx].defIV, ov[R.corv.idx].staIV]], [2444, true, IV.corv]);
  eq('T6 Noivern keeps 2856 and gets the IV', [ov[R.noi.idx].cp, ov[R.noi.idx].ivMeasured, ov[R.noi.idx].atkIV], [undefined, true, noiRead[0]]);
  eq('T6 Sharpedo 1986 -> 1936', [ov[R.shark.idx].cp, ov[R.shark.idx].ivMeasured], [1936, true]);
  eq('T6 Moltres 1933 -> 1932', ov[R.molt.idx].cp, 1932);
  eq('T6 Kingdra: IV applied, CP left blank', [ov[R.kingdra.idx].ivMeasured, ov[R.kingdra.idx].cp, ov[R.kingdra.idx].atkIV], [true, undefined, 15]);
  ok('T6 Kingdra got the rank fields too', ov[R.kingdra.idx].great !== undefined && ov[R.pawn.idx].ivMeasured === true);
  eq('T6 the rows added without IV are untouched', ADDED_NO_IV.map(k => ov[D[k].idx]), ADDED_NO_IV.map(() => undefined));
  eq('T6 report line', com.extra.twinLine, 'merged 9, removed 4 duplicates, 9 still without IV');
  eq('T6 the plan is cleared', com.extra.twinPlan, null);
  // a pair whose IVs turn out to contradict at apply time is skipped and leaves the row as it was
  const rr2 = [detail('Noivern', 2856, 169)], c2 = mk(rr2, { state: { rcProvenList: [read('Noivern', 2876, 169, [0, 0, 0])] } });
  if (typeof c2.twinApply === 'function') c2.twinApply();
  eq('T6 nothing to merge: line says merged 0', c2.calls.commit ? c2.calls.commit.extra.twinLine : 'merged 0, removed 0 duplicates, 1 still without IV', 'merged 0, removed 0 duplicates, 1 still without IV');
});

function T7() {
  const c = mk(roster(), { state: { rcProvenList: READS } });
  if (typeof c.twinMerge !== 'function') return ok('T7 helper exists', false);
  c.twinMerge();
  eq('T7 nothing yet when the snapshot is requested', c.calls.order, ['snapshot']);
  return new Promise(res => setTimeout(() => {
    eq('T7 snapshot first (forced), then the commit', [c.calls.order, c.calls.snap[0], c.calls.snap[1].force], [['snapshot', 'snapshot-done', 'commit'], 'before twin merge', true]);
    res();
  }, 60));
}
Promise.resolve().then(T7).catch(e => ok('T7 ran without error', false, e.message)).then(finish);

function finish() {
  guarded('T8', () => {
    const c = mk(roster(), { state: { rcProvenList: READS } });
    if (typeof c.twinFind !== 'function') return ok('T8 helper exists', false);
    c.twinFind();
    ok('T8 preview stored, nothing applied', c.state.twinPlan && c.state.twinPlan.pairs.length === 9 && !c.calls.commit && c.state.removedIds.length === 0 && Object.keys(c.state.ivOverrides).length === 0);
    const v = c.twinVals();
    ok('T8 the merge button shows the count', v.canMerge && v.mergeLabel === 'MERGE 9 TWINS');
    ok('T8 preview lines: name, row CP/HP -> read CP/HP, IVs, counts', /TWINS: 9 found · 9 rows left without IV/.test(v.text) && /- Kingdra CP — \/ 159 HP → read CP 281 \/ 159 HP · IV 15\/15\/15/.test(v.text)
      && /- Noivern CP 2856 \/ 169 HP → read CP 2876 \/ 169 HP/.test(v.text) && /ADDED, NO IV APPLIED: 9/.test(v.text) && /- Geodude CP 511 \/ 69 HP/.test(v.text));
    const none = mk([], {}); none.twinFind();
    ok('T8 no IV import yet says so', /Run the IV import first/.test(none.twinVals().text));
    const w = mk([]); w.addIvOnlyPokemon([{ name: 'Geodude', cp: 511, hp: 69 }]);
    ok('T8 the IV-only add path and the new record carry no new field (the import goldens pin the records)', !!w.calls.rows && Object.keys(w.calls.rows[0]).join() === 'name,dex,cp,hp' && !/ivOnlyAdd/.test(SRC));
    ok('T8 the IV import section has the buttons', /twins\.find/.test(SRC) && /twins\.merge/.test(SRC) && /FIND TWINS/.test(SRC) && /twins: typeof this\.twinVals === 'function'/.test(SRC));
    const region = SRC.slice(SRC.indexOf('// ---- Twin merge'), SRC.indexOf('// A read whose CP/HP did not come out exactly right'));
    ok('T8 the new code never names the three IV fields (the reader contract counts them)', region.length > 500 && !/\b(atkIV|defIV|staIV)\b/.test(region));
  });
  guarded('T9', () => {
    const c = mk(roster(), { skip: ['ivsOf', 'baseStatCandidates'] }), full = mk(roster());
    const key = x => x.pairs.map(p => [p.idx, p.cpFix, p.weak, p.dupIdx]);
    ok('T9 no ivsOf, no baseStatCandidates: the same nine twins', have(c) && c.twinPairs(roster(), READS).pairs.length === 9);
    if (have(c)) eq('T9 identical to the full context', key(c.twinPairs(c.effectiveRosterForMatch(), READS)), key(full.twinPairs(full.effectiveRosterForMatch(), READS)));
    ok('T9 the render vals guard the call and have a fallback', /twins: typeof this\.twinVals === 'function' \? this\.twinVals\(\) : \{ open: false/.test(SRC));
  });
  t.exit();
}
