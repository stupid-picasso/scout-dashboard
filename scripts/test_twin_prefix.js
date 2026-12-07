#!/usr/bin/env node
/**
 * test_twin_prefix.js - twin merge, follow-up: (A) an IV read whose CP lost its last 2-3 digits pairs with the roster row it is a prefix of, only when the
 * read's spread is consistent with the ROW's full CP and HP; (B) rows the IV video added with no IV, whose own read carries a spread that CP/HP prove
 * (exactly one spread choice), are listed as "ready to apply" and applied by the same merge. Fixtures are the owner's real report numbers.
 *   P1 real truncated pairs: which pair (Wurmple) and which are refused by the arithmetic (Greninja, Pawniard, Ducklett) with the reason
 *   P2 a 3-digit truncation with a spread that fits pairs; a spread that fits no row CP never pairs; negative controls (HP differs, two rows, two reads)
 *   P3 real ready rows: the five consistent ones are ready, the four whose IV fits no CP/HP stay out; a measured row is never touched
 *   P4 the preview text and the merge button count, and twinApply puts the ready IVs on the rows (and nothing else)
 * USAGE: node scripts/test_twin_prefix.js     IMPORT_SRC=<path> runs it on another copy of the source (used to prove it fails on the old one).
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
const REAL = ['twinPairs', 'twinReads', 'twinText', 'twinApply', 'twinVals', 'ivsOf', 'baseStatCandidates', 'applyMeasuredIv', 'unsureSpreadChoices',
  'appraisalHintFromItem', 'spreadFitsStars', 'measuredSpreadOrder', 'reviewRow', 'newRecord'];
function mk(roster, o) {
  o = o || {};
  const calls = {};
  const ctx = { calls, mechanics: m, state: { ivOverrides: {}, removedIds: [], roster: [], addedPokemon: [], ...(o.state || {}) }, effectiveRosterForMatch: () => roster,
    isShadow: () => false, littleCupEligible: () => false, statusCode: () => '0', maxPatch: () => ({}), emptyLeague: () => ({}),
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    commitBaked(ov, extra) { calls.commit = { ov, extra }; } };
  REAL.forEach(n => { if (o.skip && o.skip.includes(n)) return; const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const pairs = (roster, reads, o) => { const c = mk(roster, o); return typeof c.twinPairs === 'function' ? c.twinPairs(roster, reads) : { pairs: [], ready: [], addedNoIv: [], noIv: [], left: -1, missing: true }; };
const dexOf = n => m.resolveDexByName(n);
let n = 100;
const detail = (name, cp, hp, o) => ({ idx: ++n, name, dex: dexOf(name), form: null, cp, hp, quickMove: 'Bite', chargeMove: 'Crunch', weight: '10.5kg', height: '0.9m', great: {}, ultra: {}, little: {}, ...o });
const added = (name, cp, hp, o) => ({ idx: ++n, name, dex: dexOf(name), form: null, cp, hp, great: {}, ultra: {}, little: {}, ...o });
const read = (name, cp, hp, ivs, o) => ({ name, cp, hp, ivs, added: false, ...o });
const spreadAt = (name, cp, hp) => { const r = m.solveIVs(m.BASE_STATS[dexOf(name)], cp, hp)[0]; return [r.atkIV, r.defIV, r.staIV]; };

guarded('P1', () => {
  // [species, row CP, HP, read CP, read IVs]: the owner's real pairs
  const REAL_PAIRS = [['Greninja', 1492, 117, 14, [5, 9, 13]], ['Wurmple', 432, 97, 4, [15, 12, 12]], ['Pawniard', 1059, 96, 10, [7, 11, 6]], ['Ducklett', 221, 73, 22, [6, 12, 9]]];
  const got = REAL_PAIRS.map(([nm, rcp, hp, pcp, iv]) => pairs([detail(nm, rcp, hp)], [read(nm, pcp, hp, iv)]).pairs.length);
  eq('P1 Wurmple 4 -> 432 pairs (IV 15/12/12 is level 27 at CP 432 / HP 97); the other three real reads do not fit their row\'s CP/HP at any level', got, [0, 1, 0, 0]);
  const w = pairs([detail('Wurmple', 432, 97)], [read('Wurmple', 4, 97, [15, 12, 12])]).pairs[0] || {};
  eq('P1 Wurmple: row CP kept (the spread reaches it), no CP change', [w.rowCp, w.readCp, w.cpFix, w.weak], [432, 4, null, false]);
  // why the three stay out: the read spread yields another CP at the only level that gives the row HP (nothing to pair on but a guess)
  const cpAtHp = (nm, iv, hp) => { const b = m.BASE_STATS[dexOf(nm)]; return m.LEVELS.filter(L => m.hpFor(b, iv[2], L) === hp).map(L => m.cpFor(b, iv, L)); };
  eq('P1 Greninja 5/9/13 gives CP 1525 at HP 117, Pawniard 7/11/6 gives 1078 at HP 96, Ducklett 6/12/9 gives 237 at HP 73 (rows say 1492 / 1059 / 221)', [cpAtHp('Greninja', [5, 9, 13], 117), cpAtHp('Pawniard', [7, 11, 6], 96), cpAtHp('Ducklett', [6, 12, 9], 73)], [[1525], [1078], [237]]);
});

guarded('P2', () => {
  const ok3 = spreadAt('Pawniard', 1059, 96), ok2 = spreadAt('Greninja', 1492, 117);
  eq('P2 a read CP that lost 3 digits (1 -> 1059) pairs when the spread fits the row', pairs([detail('Pawniard', 1059, 96)], [read('Pawniard', 1, 96, ok3)]).pairs.length, 1);
  eq('P2 Greninja 14 -> 1492 pairs with a spread that fits 1492 / 117', pairs([detail('Greninja', 1492, 117)], [read('Greninja', 14, 117, ok2)]).pairs.length, 1);
  eq('P2 the arithmetic is the row\'s: a spread that fits no CP of the row is refused', pairs([detail('Greninja', 1492, 117)], [read('Greninja', 14, 117, [0, 0, 0])]).pairs.length, 0);
  eq('P2 not a prefix (CP 15 for 1492), same arithmetic: not paired', pairs([detail('Greninja', 1492, 117)], [read('Greninja', 15, 117, ok2)]).pairs.length, 0);
  // negative controls
  eq('P2 Gastly read CP 44 HP 55 vs roster 496 / 57: the HP differs', pairs([detail('Gastly', 496, 57)], [read('Gastly', 44, 55, spreadAt('Gastly', 496, 57))]).pairs.length, 0);
  eq('P2 two rows that both fit one read: nothing', pairs([detail('Pawniard', 1059, 96), detail('Pawniard', 1059, 96)], [read('Pawniard', 10, 96, ok3)]).pairs.length, 0);
  eq('P2 two reads for one row: nothing', pairs([detail('Pawniard', 1059, 96)], [read('Pawniard', 10, 96, ok3), read('Pawniard', 105, 96, ok3)]).pairs.length, 0);
  eq('P2 a wrong row that fails the arithmetic does not pair, and does not block the right one', pairs([detail('Pawniard', 1059, 96), detail('Pawniard', 1033, 96)], [read('Pawniard', 10, 96, ok3)]).pairs.map(p => p.rowCp), [1059]);
  eq('P2 a CP-less row behaves as before (any CP, HP check)', pairs([detail('Pawniard', null, 96)], [read('Pawniard', 10, 96, [7, 11, 6])]).pairs.length, 1);
});

const READY = [['Geodude', 'Alola', 511, 69, [5, 12, 15]], ['Poliwag', null, 401, 73, [12, 12, 10]], ['Shuppet', null, 70, 28, [15, 9, 7]], ['Ralts', null, 179, 54, [7, 12, 15]], ['Sableye', null, 829, 90, [14, 12, 15]]];
const NOT = [['Pawniard', null, 512, 71, [8, 15, 10]], ['Wooloo', null, 149, 54, [2, 13, 13]], ['Bounsweet', null, 185, 69, [11, 14, 13]], ['Kingdra', null, 2655, 155, [13, 14, 13]]];
const NINE = READY.concat(NOT);
const nineRows = () => NINE.map(([nm, form, cp, hp]) => added(nm, cp, hp, { form }));
const nineReads = () => NINE.map(([nm, form, cp, hp, iv]) => read(nm, cp, hp, iv, { added: true }));

guarded('P3', () => {
  const r = pairs(nineRows(), nineReads());
  eq('P3 ready: the five whose IV fits their CP and HP', (r.ready || []).map(x => x.name + ' ' + x.cp).sort(), READY.map(x => x[0] + (x[1] ? ' (' + x[1] + ')' : '') + ' ' + x[2]).sort());
  eq('P3 the four whose IV fits no spread at that CP/HP stay in "added, no IV"', r.addedNoIv.map(x => x.name).sort(), NOT.map(x => x[0]).sort());
  eq('P3 no twin pairs, rows left without IV: the four', [r.pairs.length, r.left], [0, 4]);
  const rows = nineRows(); rows[1] = { ...rows[1], ivMeasured: true, atkIV: 1, defIV: 1, staIV: 1 };
  eq('P3 a row that already has a measured IV is never ready', (pairs(rows, nineReads()).ready || []).map(x => x.name).includes('Poliwag'), false);
  const man = nineRows(); man[2] = { ...man[2], ivManual: true, ivMeasured: true, atkIV: 1, defIV: 1, staIV: 1 };
  eq('P3 an owner-set IV is never ready', (pairs(man, nineReads()).ready || []).map(x => x.name).includes('Shuppet'), false);
  const two = nineRows().concat([added('Ralts', 179, 54)]);
  eq('P3 two rows for one read: not ready', (pairs(two, nineReads()).ready || []).map(x => x.name).includes('Ralts'), false);
  eq('P3 an unsure read with more than one allowed spread is not ready', (pairs([added('Ralts', 179, 54)], [read('Ralts', 179, 54, [7, 12, 14], { added: true })]).ready || []).length, 0);
  const bare = (name) => pairs([added(name, 179, 54)], [read(name, 179, 54, [7, 12, 15], { added: true })], { skip: ['unsureSpreadChoices', 'appraisalHintFromItem', 'spreadFitsStars', 'measuredSpreadOrder'] });
  eq('P3 without unsureSpreadChoices (stubbed context) the same row is ready by the fallback', (bare('Ralts').ready || []).length, 1);
});

guarded('P4', () => {
  const rows = nineRows(), reads = nineReads(), c = mk(rows, { state: { rcProvenList: reads } });
  c.state.twinPlan = c.twinPairs(rows, reads); c.state.twinOpen = true;
  const v = c.twinVals();
  ok('P4 preview lists the ready rows with a count', /READY TO APPLY \(IV fits CP\/HP\): 5/.test(v.text) && /- Poliwag CP 401 \/ 73 HP · IV 12\/12\/10/.test(v.text) && /ADDED, NO IV APPLIED: 4/.test(v.text));
  eq('P4 the MERGE button counts them', [v.canMerge, v.mergeLabel], [true, 'MERGE 5 TWINS']);
  c.twinApply();
  const com = c.calls.commit, ov = com ? com.ov : {};
  ok('P4 twinApply committed', !!com);
  eq('P4 the five get their measured IV', READY.map(([nm, f, cp, hp, iv], i) => { const o = ov[rows[i].idx] || {}; return [o.ivMeasured === true, [o.atkIV, o.defIV, o.staIV].join('/')]; }), READY.map(x => [true, x[4].join('/')]));
  eq('P4 the other four rows are untouched', NOT.map((x, i) => ov[rows[READY.length + i].idx]), NOT.map(() => undefined));
  eq('P4 nothing retired, report line counts them', [com.extra.removedIds.length, com.extra.twinLine], [0, 'merged 5, removed 0 duplicates, 4 still without IV']);
});
t.exit();
