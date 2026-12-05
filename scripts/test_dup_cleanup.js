#!/usr/bin/env node
/**
 * test_dup_cleanup.js - Bulk tab, one-time "possible duplicates" clean-up. On the real method source and the real mechanics data.
 *   T1 Noivern fixture: the CP 2876 row (IVs 15/15/13, no size or moves) is a duplicate reading of the real 2856 row; the CP-less
 *      139.93kg / 2.29m row and the CP 2828 row with the same size are one Pokemon (B+C pair)
 *   T2 A+B pair: CP + IVs row (no size/moves) with the CP-less detail row; the detail row stays and takes the CP, IV pin and source
 *   T3 uniqueness: two CP-less partners for one A, or two A rows for one B, leave everything alone
 *   T4 a CP-less row with no partner is untouched (and counted as lonely)
 *   T5 skip rules: favourite / shiny / lucky / costume on either row, a different gender or status, differing moves or size
 *   T6 reachability: an A whose CP the species cannot reach (or that is not among B's own CP candidates, or that its IVs cannot reach) is not paired
 *   T7 duplicate readings never touch a row with size/moves, a CP the IVs can reach, a row without IVs, or a different species/HP/IVs
 *   T8 apply + undo: removedIds / overrides change, the receipt puts them back exactly; skipped pairs are left out; an edit made since is kept
 *   T9 confirm tap + bulkAnimateOut, and the Bulk badge counts the suggestions (and tolerates a context without the helper)
 * USAGE: node scripts/test_dup_cleanup.js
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
const REAL = ['dupCleanupFind', 'dupCleanupPlan', 'dupCleanupOpen', 'dupCleanupCount', 'dupCleanupSkip', 'dupCleanupAsk', 'dupCleanupApply', 'dupCleanupUndo', 'dupCleanupVals',
  'baseStatCandidates', 'bulkBadge'];
function makeCtx(state, skip) {
  const calls = { confirm: [], closed: 0, animated: [], pushed: 0 };
  const ctx = {
    calls, mechanics, state: { roster: [], addedPokemon: [], ivOverrides: {}, removedIds: [], dupSkip: [], dupReceipt: null, importHold: [], bulkSkip: [], ...(state || {}) },
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    askConfirm(o) { calls.confirm.push(o); }, closeConfirm() { calls.closed++; }, bulkAnimateOut(key, commit) { calls.animated.push(key); commit(); }, pushNow() { calls.pushed++; },
    bulkFormPending: () => [], bulkTypePending: () => [], bulkNamePending: () => [], costumeEvolvePending: () => []
  };
  REAL.forEach(n => { if (skip && skip.includes(n)) return; const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const have = c => typeof c.dupCleanupFind === 'function';
const find = (rows, skip) => { const c = makeCtx({}, skip); return have(c) ? c.dupCleanupFind(rows) : { pairs: [], readings: [], lonely: 0, missing: true }; };
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const ids = list => list.map(x => [x.keep, x.drop]);

// ---- fixtures ----------------------------------------------------------------------------------------------------------------------------
const NOI = 715;
const noi = (idx, o) => ({ idx, name: 'Noivern', dex: NOI, form: null, gender: 'M', shadowPurified: '0', ...o });
const real2856 = noi(408, { cp: 2856, hp: 169, atkIV: 15, defIV: 15, staIV: 13, ivMeasured: true, ivSource: 'appraisal', quickMove: 'Air Slash', chargeMove: 'Hurricane', weight: '106.21kg', height: '1.89m' });
const real2883 = noi(381, { cp: 2883, hp: 171, atkIV: 15, defIV: 13, staIV: 14, ivMeasured: true, quickMove: 'Bite', chargeMove: 'Heat Wave', weight: '149.1kg', height: '1.94m' });
const dup2876 = noi(1272, { cp: 2876, hp: 169, atkIV: 15, defIV: 15, staIV: 13, ivMeasured: true, ivSource: 'appraisal', gender: '', scanDate: '2026-12-05' });
const bNoi = noi(394, { cp: null, hp: 169, quickMove: 'Bite', chargeMove: 'Heat Wave', weight: '139.93kg', height: '2.29m', scanDate: '2026-12-03' });
const cNoi = noi(2001, { cp: 2828, hp: 169, atkIV: 14, defIV: 13, staIV: 13, ivMeasured: true, ivSource: 'appraisal', quickMove: 'Bite', chargeMove: 'Heat Wave', weight: '139.93kg', height: '2.29m' });

const TW = 387;
const turt = mechanics.solveIVs(mechanics.BASE_STATS[TW], 648, 95)[0];
const aT = (idx, o) => ({ idx, name: 'Turtwig', dex: TW, form: null, cp: 648, hp: 95, atkIV: turt.atkIV, defIV: turt.defIV, staIV: turt.staIV, ivMeasured: true, ivSource: 'appraisal', gender: 'F', shadowPurified: '0', scanDate: '2026-12-05', ...o });
const bT = (idx, o) => ({ idx, name: 'Turtwig', dex: TW, form: null, cp: null, hp: 95, quickMove: 'Tackle', chargeMove: 'Seed Bomb', weight: '10.2kg', height: '0.41m', gender: 'F', shadowPurified: '0', scanDate: '2026-12-03', ...o });

guarded('noivern', function () {
  const c = makeCtx(); ok('T1 the finder exists', have(c));
  const r = find([real2856, real2883, dup2876, bNoi, cNoi]);
  eq('T1 2876 is a duplicate reading of 2856', r.readings.map(x => [x.drop, x.keep]), [[1272, 408]]);
  ok('T1 the reading says why', /CP 2876 is not reachable/.test((r.readings[0] || {}).otherText || '') && /CP 2856/.test((r.readings[0] || {}).otherText || ''));
  eq('T1 2828 and the CP-less 139.93kg row are a B+C pair; the CP-less row stays', r.pairs.map(x => [x.kind, x.keep, x.drop]), [['bc', 394, 2001]]);
  eq('T1 the kept row takes the CP and the IV pin', [r.pairs[0].patch.cp, r.pairs[0].patch.atkIV, r.pairs[0].patch.ivMeasured, r.pairs[0].patch.ivSource], [2828, 14, true, 'appraisal']);
  eq('T1 the real rows are not offered', [r.pairs, r.readings].map(l => l.filter(x => x.keep === 381 || x.drop === 381 || x.drop === 408).length), [0, 0]);
  eq('T1 nothing lonely', r.lonely, 0);
  // the CP row with more detail stays instead
  const rich = { ...cNoi, type: 'Flying / Dragon', sizeClass: 'normal', candy: 12 };
  const r2 = find([rich, { ...bNoi, scanDate: null }]);
  eq('T1 the row with more detail stays (C here), B is dropped', r2.pairs.map(x => [x.keep, x.drop]), [[2001, 394]]);
  ok('T1 and it gets no new CP', !('cp' in r2.pairs[0].patch));
  // a Noivern reading whose twin was already merged: nothing left to offer
  eq('T1 after the twin is gone nothing is offered', find([real2856, real2883, bNoi]).pairs.length, 0);
});

guarded('abPair', function () {
  const r = find([aT('a1'), bT('b1')]);
  eq('T2 one A+B pair, the detail row stays', ids(r.pairs), [['b1', 'a1']]);
  const p = r.pairs[0] || { patch: {} };
  eq('T2 the kept row gets the CP, IVs, pin and source', [p.patch.cp, p.patch.atkIV, p.patch.defIV, p.patch.staIV, p.patch.ivMeasured, p.patch.ivSource], [648, turt.atkIV, turt.defIV, turt.staIV, true, 'appraisal']);
  ok('T2 it does not carry the scan date, name or HP', !('scanDate' in p.patch) && !('name' in p.patch) && !('hp' in p.patch) && !('idx' in p.patch));
  ok('T2 the card shows both sides', /CP 648/.test(p.readText || '') && /Tackle/.test(p.otherText || '') && /10\.2kg/.test(p.otherText || ''), p);
  eq('T2 different HP: no pair', find([aT('a1'), bT('b1', { hp: 96 })]).pairs.length, 0);
  eq('T2 different species: no pair', find([aT('a1'), bT('b1', { name: 'Grotle', dex: 388 })]).pairs.length, 0);
  eq('T2 different form: no pair', find([aT('a1'), bT('b1', { form: 'alolan' })]).pairs.length, 0);
  eq('T2 numeric weight and height work', find([aT('a1'), bT('b1', { weight: 10.2, height: 0.41 })]).pairs.length, 1);
  eq('T2 a row with an owner IV pin on both sides that agree still pairs', find([aT('a1'), bT('b1', { atkIV: turt.atkIV, defIV: turt.defIV, staIV: turt.staIV, ivManual: true })]).pairs.length, 1);
  const o = find([aT('a1'), bT('b1', { cp: 648 })]);
  eq('T2 a B that has a CP is not a B (no A+B pair)', o.pairs.filter(x => x.kind === 'ab').length, 0);
});

guarded('unique', function () {
  eq('T3 two CP-less partners for one A: untouched', find([aT('a1'), bT('b1'), bT('b2', { weight: '11kg' })]).pairs.length, 0);
  eq('T3 two A rows for one B: untouched', find([aT('a1'), aT('a2', { atkIV: null, defIV: null, staIV: null }), bT('b1')]).pairs.length, 0);
  eq('T3 a CP-less row with no detail also counts as a partner', find([aT('a1'), bT('b1'), bT('b2', { weight: null, height: null, quickMove: null, chargeMove: null })]).pairs.length, 0);
  eq('T3 other-HP rows do not disturb a pair', find([aT('a1'), bT('b1'), bT('b3', { hp: 90 }), aT('a3', { hp: 90, cp: 585, atkIV: null, defIV: null, staIV: null })]).pairs.length >= 1, true);
  eq('T3 two CP-less rows want one CP row (B+C): untouched', find([bNoi, { ...bNoi, idx: 395 }, cNoi]).pairs.length, 0);
  eq('T3 two CP rows with the CP-less row size: untouched', find([bNoi, cNoi, { ...cNoi, idx: 2002, cp: 2827 }]).pairs.length, 0);
});

guarded('lonely', function () {
  const r = find([bT('b1'), bNoi, real2856]);
  eq('T4 CP-less rows with no partner are untouched', [r.pairs.length, r.readings.length, r.lonely], [0, 0, 2]);
  const r2 = find([aT('a1'), bT('b1'), bNoi]);
  eq('T4 only the certain one is paired, the other CP-less row is counted lonely', [r2.pairs.length, r2.lonely], [1, 1]);
});

guarded('skipRules', function () {
  ['favorite', 'shiny', 'lucky', 'costume'].forEach(f => {
    const pa = find([aT('a1', { [f]: true }), bT('b1')]).pairs, pb = find([aT('a1'), bT('b1', { [f]: true })]).pairs, pc = find([bNoi, { ...cNoi, [f]: true }]).pairs;
    eq('T5 ' + f + ' on the A row: paired, carried onto the kept row', [pa.length, pa[0] && pa[0].patch[f]], [1, true]);
    eq('T5 ' + f + ' on the B row: paired, nothing to carry', [pb.length, pb[0] && f in pb[0].patch], [1, false]);
    eq('T5 ' + f + ' on the C row: paired', pc.length, 1);
  });
  eq('T5 lucky on both rows: carried or kept, no conflict', find([aT('a1', { lucky: true }), bT('b1', { lucky: true })]).pairs.length, 1);
  eq('T5 different costumes on the two rows: skipped', find([aT('a1', { costume: 'party hat' }), bT('b1', { costume: 'witch hat' })]).pairs.length, 0);
  eq('T5 the same costume on both: paired', find([aT('a1', { costume: 'party hat' }), bT('b1', { costume: 'party hat' })]).pairs.length, 1);
  eq('T5 shiny on the dropped row only: kept row gets shiny and its state', (() => { const p = find([aT('a1', { shiny: true, shinyState: 'suspected' }), bT('b1')]).pairs[0]; return [p.patch.shiny, p.patch.shinyState]; })(), [true, 'suspected']);
  eq('T5 confirmed shiny beats suspected', (() => { const p = find([aT('a1', { shiny: true, shinyState: null }), bT('b1', { shiny: true, shinyState: 'suspected' })]).pairs[0]; return [p.patch.shiny, p.patch.shinyState]; })(), [undefined, null]);
  eq('T5 suspected on the dropped row does not weaken a confirmed kept row', (() => { const p = find([aT('a1', { shiny: true, shinyState: 'suspected' }), bT('b1', { shiny: true, shinyState: null })]).pairs[0]; return ['shinyState' in p.patch, 'shiny' in p.patch]; })(), [false, false]);
  eq('T5 a flagged reading row is still never removed', find([real2856, { ...dup2876, favorite: true }]).readings.length, 0);
  eq('T5 different gender: skipped', find([aT('a1', { gender: 'M' }), bT('b1')]).pairs.length, 0);
  eq('T5 the IV row claims Shadow, the detail row does not: skipped', find([aT('a1', { shadowPurified: '1' }), bT('b1')]).pairs.length, 0);
  eq('T5 the IV row holds the default status and the detail row Shadow: paired, Shadow kept', find([aT('a1'), bT('b1', { shadowPurified: '1' })]).pairs.map(x => 'shadowPurified' in x.patch), [false]);
  eq('T5 B+C with different status: skipped', find([bNoi, { ...cNoi, shadowPurified: '1' }]).pairs.length, 0);
  eq('T5 B+C with a different weight is no twin', find([bNoi, { ...cNoi, weight: '139.9kg' }]).pairs.length, 0);
  eq('T5 B+C with a different height is no twin', find([bNoi, { ...cNoi, height: '2.3m' }]).pairs.length, 0);
  eq('T5 B+C with different moves is skipped', find([bNoi, { ...cNoi, quickMove: 'Air Slash' }]).pairs.length, 0);
  eq('T5 B+C with different IV pins held by both: skipped', find([{ ...bNoi, atkIV: 1, defIV: 2, staIV: 3 }, cNoi]).pairs.length, 0);
  eq('T5 B+C with the same moves and size: paired', find([bNoi, cNoi]).pairs.length, 1);
  eq('T5 A+B whose IV pin disagrees with B: skipped', find([aT('a1'), bT('b1', { atkIV: (turt.atkIV + 1) % 16 })]).pairs.length, 0);
  eq('T5 A with a different type: skipped', find([aT('a1', { type: 'Grass' }), bT('b1', { type: 'Fire' })]).pairs.length, 0);
});

guarded('reach', function () {
  eq('T6 a CP the species cannot reach at this HP: not paired', find([aT('a1', { cp: 2000, atkIV: null, defIV: null, staIV: null }), bT('b1')]).pairs.length, 0);
  eq('T6 a CP it reaches but IVs that cannot make it: not paired', find([aT('a1', { atkIV: (turt.atkIV + 5) % 16, defIV: (turt.defIV + 5) % 16 }), bT('b1')]).pairs.length, 0);
  eq('T6 no IVs on A, a reachable CP: paired', find([aT('a1', { atkIV: null, defIV: null, staIV: null, ivMeasured: false }), bT('b1')]).pairs.length, 1);
  eq('T6 B with CP candidates that include the CP: paired', find([aT('a1'), bT('b1', { cpCandidates: [640, 648], cpCheck: true })]).pairs.length, 1);
  eq('T6 B with CP candidates that do not include it: not paired', find([aT('a1'), bT('b1', { cpCandidates: [640, 651], cpCheck: true })]).pairs.length, 0);
  const ctx = makeCtx({}); ctx.mechanics = null;
  eq('T6 without mechanics nothing is offered', have(ctx) ? ctx.dupCleanupFind([aT('a1'), bT('b1')]).pairs.length : -1, 0);
});

guarded('readings', function () {
  const E = real2856;
  eq('T7 the Noivern reading', find([E, dup2876]).readings.length, 1);
  eq('T7 a row with weight is never a reading', find([E, { ...dup2876, weight: '120kg' }]).readings.length, 0);
  eq('T7 a row with a height is never a reading', find([E, { ...dup2876, height: '2m' }]).readings.length, 0);
  eq('T7 a row with a move is never a reading', find([E, { ...dup2876, quickMove: 'Bite' }]).readings.length, 0);
  eq('T7 a CP the IVs can reach (another level) is not a reading', find([E, { ...dup2876, cp: 2800 }]).readings.length, mechanics.solveIVs(mechanics.BASE_STATS[NOI], 2800, 169).some(s => s.atkIV === 15 && s.defIV === 15 && s.staIV === 13) ? 0 : 1);
  const noIv = { ...dup2876, atkIV: null, defIV: null, staIV: null, ivMeasured: false, ivSource: null };
  const w = find([E, noIv]);
  eq('T7 no IVs (the IV read contradicted the CP, so none was pinned): a reading only when one digit from exactly one fuller row', w.readings.map(x => [x.drop, x.keep]), [[1272, 408]]);
  ok('T7 and the card says so', /One digit from CP 2856/.test((w.readings[0] || {}).otherText || ''));
  eq('T7 no IVs and not one digit away: not a reading', find([E, { ...noIv, cp: 2800 }]).readings.length, 0);
  eq('T7 no IVs and one digit from two rows: not a reading', find([E, noi(5, { cp: 2886, hp: 169, quickMove: 'Bite', weight: '1kg', height: '1m' }), noIv]).readings.length, 0);
  eq('T7 no IVs, the other row is as bare as it: not a reading', find([{ ...noIv, idx: 8, cp: 2856 }, noIv]).readings.length, 0);
  eq('T7 the hidden-CP row stays when the 2876 row is the misread (real roster)', (() => { const r = find([E, real2883, noIv, bNoi]); return [r.readings.map(x => x.drop), r.pairs.length, r.lonely]; })(), [[1272], 0, 1]);
  eq('T7 a CP one digit from another row is not given to a CP-less row (A+B guard)', find([E, { ...noIv }, bNoi]).pairs.length, 0);
  eq('T7 other IVs: not a reading', find([E, { ...dup2876, atkIV: 14 }]).readings.length, 0);
  eq('T7 other HP: not a reading', find([E, { ...dup2876, hp: 170 }]).readings.length, 0);
  eq('T7 other species: not a reading', find([E, { ...dup2876, name: 'Noibat', dex: 714 }]).readings.length, 0);
  eq('T7 same CP twice is not a reading (that is an ordinary duplicate row)', find([E, { ...dup2876, cp: 2856 }]).readings.length, 0);
  eq('T7 favourite row: skipped', find([E, { ...dup2876, favorite: true }]).readings.length, 0);
  eq('T7 a different gender: skipped', find([E, { ...dup2876, gender: 'F' }]).readings.length, 0);
  eq('T7 the other row must itself be reachable', find([{ ...E, cp: 2877 }, dup2876]).readings.length, 0);
  ok('T7 the reading is not also a partner: an A+B pair is formed with the real row only', (() => {
    const r = find([E, dup2876, noi(7, { cp: null, hp: 169, quickMove: 'Bite', weight: '120kg', height: '2m' })]);
    return r.readings.length === 1 && ids(r.pairs).join() === '7,408' || (r.readings.length === 1 && r.pairs.length === 0);
  })());
});

guarded('applyUndo', function () {
  const roster = [aT(1), bT(2), real2856, { ...dup2876, idx: 3 }, noi(4, { cp: 2856, hp: 169, atkIV: 15, defIV: 15, staIV: 13, quickMove: 'Air Slash', weight: '1kg', height: '1m' })];
  const c = makeCtx({ roster, removedIds: [99], ivOverrides: { 2: { lucky: false }, 77: { favorite: true } } });
  ok('T8 the plan exists', typeof c.dupCleanupPlan === 'function');
  if (typeof c.dupCleanupPlan !== 'function') return;
  const before = JSON.stringify({ r: c.state.removedIds, o: c.state.ivOverrides });
  const plan = c.dupCleanupPlan();
  eq('T8 the plan is cached on the data', c.dupCleanupPlan() === plan, true);
  eq('T8 one pair and one reading', [plan.pairs.length, plan.readings.length], [1, 1]);
  c.dupCleanupApply('pairs');
  eq('T8 the A row is retired', c.state.removedIds.slice().sort(), [1, 99]);
  eq('T8 the B row got the CP and IV pin, its own override kept', [c.state.ivOverrides[2].cp, c.state.ivOverrides[2].atkIV, c.state.ivOverrides[2].lucky, c.state.ivOverrides[77].favorite], [648, turt.atkIV, false, true]);
  eq('T8 the receipt', [c.state.dupReceipt.kind, c.state.dupReceipt.n], ['pairs', 1]);
  eq('T8 the cloud push ran', c.calls.pushed > 0, true);
  eq('T8 the pair is gone from the plan', c.dupCleanupPlan().pairs.length, 0);
  c.dupCleanupUndo();
  eq('T8 undo restores removedIds and overrides exactly', JSON.stringify({ r: c.state.removedIds, o: c.state.ivOverrides }), before);
  eq('T8 the receipt is spent and the pair is back', [c.state.dupReceipt, c.dupCleanupPlan().pairs.length], [null, 1]);
  c.dupCleanupApply('readings');
  eq('T8 the reading is removed', c.state.removedIds.slice().sort(), [3, 99]);
  eq('T8 nothing to carry for a reading: overrides unchanged', JSON.stringify(c.state.ivOverrides), JSON.stringify({ 2: { lucky: false }, 77: { favorite: true } }));
  c.dupCleanupUndo();
  eq('T8 undo of a reading', JSON.stringify({ r: c.state.removedIds, o: c.state.ivOverrides }), before);
  // a row that was already retired stays retired after undo; an edit made after the merge is kept
  const d = makeCtx({ roster: [aT(1), bT(2)], removedIds: [], ivOverrides: {} });
  d.dupCleanupApply('pairs');
  d.setState({ ivOverrides: { ...d.state.ivOverrides, 2: { ...d.state.ivOverrides[2], favorite: true } } });
  d.dupCleanupUndo();
  eq('T8 an edit made after the merge survives the undo', [d.state.ivOverrides[2] && d.state.ivOverrides[2].favorite, d.state.ivOverrides[2] && d.state.ivOverrides[2].cp, d.state.removedIds], [true, undefined, []]);
  // flags: the merge carries a favourite onto the kept row, undo restores both rows' own flags
  const f = makeCtx({ roster: [aT(1, { favorite: true, shiny: true, shinyState: null }), bT(2, { shiny: true, shinyState: 'suspected' })], ivOverrides: { 2: { shinyState: 'suspected' } } });
  f.dupCleanupApply('pairs');
  eq('T8 flags: the kept row is favourite, shiny confirmed', [f.state.ivOverrides[2].favorite, f.state.ivOverrides[2].shiny, f.state.ivOverrides[2].shinyState], [true, undefined, null]);
  eq('T8 flags: the dropped row is retired but its own flags are untouched', [f.state.removedIds, f.state.roster[0].favorite, f.state.roster[0].shinyState], [[1], true, null]);
  f.dupCleanupUndo();
  eq('T8 flags: undo restores the kept row override and un-retires the other', [f.state.ivOverrides, f.state.removedIds], [{ 2: { shinyState: 'suspected' } }, []]);
  // skipped pairs stay out
  const e = makeCtx({ roster: [aT(1), bT(2), noi(5, { cp: null, hp: 169, quickMove: 'Bite', weight: '1kg', height: '1m' }), noi(6, { cp: 2828, hp: 169, atkIV: 14, defIV: 13, staIV: 13, quickMove: 'Bite', weight: '1kg', height: '1m' })] });
  eq('T8 two pairs open', e.dupCleanupCount(), 2);
  const first = e.dupCleanupOpen().pairs[0].key;
  e.dupCleanupSkip(first);
  eq('T8 a skipped pair is not counted', e.dupCleanupCount(), 1);
  e.dupCleanupApply('pairs');
  eq('T8 only the unskipped pair is merged', e.state.removedIds.length, 1);
  eq('T8 the skipped one is left', e.dupCleanupPlan().pairs.map(x => x.key).includes(first), true);
  const v = e.dupCleanupVals();
  eq('T8 template values: list, label and receipt line', [v.hasDupPairs, v.dupPairCount, v.dupPairLabel, v.hasDupReadings, v.hasDupReceipt, v.dupReceiptLine], [false, 0, 'Merge 0', false, true, 'Merged 1 pair.']);
});

guarded('confirmAndBadge', function () {
  const c = makeCtx({ roster: [aT(1), bT(2), real2856, { ...dup2876, idx: 3 }] });
  if (!have(c)) { ok('T9 helpers exist', false); return; }
  c.dupCleanupAsk('pairs');
  eq('T9 one confirm sheet', c.calls.confirm.length, 1);
  ok('T9 it names the count', /Merge 1 pair\?/.test(c.calls.confirm[0].title) && c.calls.confirm[0].actions[0].label === 'MERGE 1', c.calls.confirm[0].title);
  eq('T9 nothing changed before the tap', c.state.removedIds, []);
  c.calls.confirm[0].actions[0].run();
  eq('T9 the tap closes the sheet, animates the card out once, then commits', [c.calls.closed, c.calls.animated, c.state.removedIds], [1, ['dup-ab'], [1]]);
  c.dupCleanupAsk('readings');
  ok('T9 the readings sheet says remove', /Remove 1 duplicate reading\?/.test(c.calls.confirm[1].title) && c.calls.confirm[1].actions[0].label === 'REMOVE 1');
  c.calls.confirm[1].actions[1].run();
  eq('T9 NOT NOW leaves everything', [c.state.removedIds, c.calls.animated.length], [[1], 1]);
  // the real animation commits after 340 ms and the helpers never touch the DOM themselves
  const body = (() => { const a = SRC.indexOf('\n  bulkAnimateOut('); return a; })();
  ok('T9 bulkAnimateOut is the existing one (340 ms commit)', body > 0 && /setTimeout\(\(\) => \{ commit\(\);/.test(SRC.slice(body, body + 1800)));
  // the badge
  const b = makeCtx({ roster: [aT(1), bT(2)] });
  eq('T9 the badge counts a suggestion', b.bulkBadge && b.bulkBadge(), '1');
  b.dupCleanupSkip(b.dupCleanupOpen().pairs[0].key);
  eq('T9 skipping one clears the badge (cache sees dupSkip)', b.bulkBadge && b.bulkBadge(), '');
  const n = makeCtx({ roster: [aT(1), bT(2)] }, ['dupCleanupCount', 'dupCleanupFind', 'dupCleanupPlan', 'dupCleanupOpen']);
  let threw = null, val = null; try { val = n.bulkBadge(); } catch (e) { threw = e.message; }
  eq('T9 a context without the helper still renders the badge (typeof guard)', [threw, val], [null, '']);
  const m = makeCtx({ roster: [aT(1), bT(2)] }); m.bulkBadge();
  m.setState({ removedIds: [1] });
  eq('T9 the badge cache sees removedIds', m.bulkBadge(), '');
});

t.exit();
