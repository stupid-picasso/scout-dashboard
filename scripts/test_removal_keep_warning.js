#!/usr/bin/env node
/**
 * test_removal_keep_warning.js - the "Remove (mistake)" paths and the single-copy trade toggle name what the app would keep before they act.
 *   R1 check-sheet Remove (askRemoveGridExtra)   R2 misread-copy remove (one tap and the bulk ask)   R3 roster menu "Remove (mistake)"
 *   R4 detail sheet removeDuplicate (source check: it sits inside a view-values closure)   R5 detail trade toggle toggleTradeOf
 *   R6 transfer and keeper search strings: a row with unknown stars may match any star term, so it blocks a batch (it did not before)
 * In every case removal stays possible, with the same Undo as before; a Pokemon with no keep reason behaves exactly as it did.
 * USAGE: node scripts/test_removal_keep_warning.js     RKW_SRC=<path> runs it on another copy of the source (used to prove it fails on origin/main)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.RKW_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const NAMES = ['removeKeepNote', 'askRemoveGridExtra', 'removeGridExtra', 'misreadCopyRemove', 'misreadCopyAsk', 'openRosterActionMenu', 'toggleTradeOf', 'buildKeeperBatches', 'buildTransferBatches'];
// keep reasons are scripted: a favourite has one, nothing else does
function mk(roster, extra) {
  const calls = { confirm: [], undo: [], removed: [], patched: [] };
  const ctx = { calls, state: { removedIds: [], gridRes: null }, misreadCopyPlan: () => roster.map(p => ({ idx: p.idx, name: p.name })), ...extra,
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    askConfirm(o) { calls.confirm.push(o); }, closeConfirm() {}, bulkAnimateOut(k, c) { c(); }, pushNow() {}, haptic() {}, _swipeTrace() {},
    offerUndo(label, keys) { calls.undo.push(label); }, removePokemon(idx) { calls.removed.push(idx); }, patchMon(idx, patch) { calls.patched.push([idx, patch]); },
    effectiveRosterForMatch() { return roster; }, keepContext(r) { return { roster: r }; }, tradeKeepReasons(p) { return p.favorite ? ['Favourite'] : p.shiny ? ['Shiny'] : []; } };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  if (extra && extra.noNote) delete ctx.removeKeepNote;
  return ctx;
}
const fav = { idx: 1, name: 'Garchomp', cp: 3000, favorite: true }, plain = { idx: 2, name: 'Zubat', cp: 100 };
const go = c => { const l = last(c); if (l && l.actions[0]) l.actions[0].run(); };
const last = c => c.calls.confirm[c.calls.confirm.length - 1];
const NOTE = /The app would keep: Garchomp \(Favourite\)/;

// R1
{ const c = mk([fav, plain]); c.askRemoveGridExtra({ idx: 1, name: 'Garchomp', cp: 3000, twins: 1 });
  t.ok('R1 the check-sheet confirm names the keep reason', c.calls.confirm.length === 1 && NOTE.test(last(c).message), last(c) && last(c).message);
  t.ok('R1 nothing is removed before the tap', c.calls.removed.length === 0);
  go(c); t.eq('R1 removal stays possible, with Undo', [c.calls.removed, c.calls.undo.length], [[1], 1]);
  const d = mk([fav, plain]); d.askRemoveGridExtra({ idx: 2, name: 'Zubat', cp: 100, twins: 1 });
  t.ok('R1 a Pokemon with no reason has no note', !/would keep/.test(last(d).message), last(d).message); }
// R2
{ const c = mk([fav, plain]); c.misreadCopyRemove([1]);
  t.ok('R2 a kept row asks first (one tap does not remove it)', c.calls.confirm.length === 1 && NOTE.test(last(c).message) && c.calls.removed.length === 0, last(c));
  go(c); t.eq('R2 the confirm removes it, with Undo', [c.calls.removed, c.calls.undo.length], [[1], 1]);
  const d = mk([fav, plain]); d.misreadCopyRemove([2]); t.eq('R2 a plain row is removed at once, as before', [d.calls.confirm.length, d.calls.removed], [0, [2]]);
  const e = mk([fav, plain], { misreadCopyPlan: () => [{ idx: 1, name: 'Garchomp' }, { idx: 2, name: 'Zubat' }] }); e.misreadCopyAsk();
  t.ok('R2 the bulk ask names the kept row', NOTE.test(last(e).message), last(e).message);
  go(e); t.ok('R2 the bulk remove goes through without a second ask', e.state.removedIds.length === 2 && e.calls.confirm.length === 1, [e.state.removedIds, e.calls.confirm.length]); }
// R3
{ const c = mk([fav, plain]); c.openRosterActionMenu(1);
  if (c.calls.confirm[0]) c.calls.confirm[0].actions.find(a => /^Remove/.test(a.label)).run();
  t.ok('R3 the roster menu "Remove (mistake)" confirm names the keep reason', c.calls.confirm.length === 2 && NOTE.test(last(c).message), last(c) && last(c).message);
  go(c); t.eq('R3 removal stays possible, with Undo', [c.calls.removed, c.calls.undo.length], [[1], 1]);
  const d = mk([fav, plain]); d.openRosterActionMenu(2); if (d.calls.confirm[0]) d.calls.confirm[0].actions.find(a => /^Remove/.test(a.label)).run();
  t.ok('R3 no reason, no note', !!last(d) && !/would keep/.test(last(d).message)); }
// R4 detail removeDuplicate: the closure builds its message with the helper
{ const i = SRC.indexOf('removeDuplicate: (e) => {'), seg = SRC.slice(i, i + 900);
  t.ok('R4 the detail removeDuplicate confirm calls the shared helper', i > 0 && /removeKeepNote\(\[p\.idx\]\)/.test(seg), seg.slice(0, 200)); }
// R5
{ const c = mk([fav, plain]); c.toggleTradeOf(fav);
  t.ok('R5 marking a kept copy for trade asks first', c.calls.confirm.length === 1 && NOTE.test(last(c).message) && c.calls.patched.length === 0, last(c));
  go(c); t.eq('R5 "mark it anyway" marks it, one undo', [c.calls.patched, c.calls.undo.length], [[[1, { forTrade: true }]], 1]);
  const d = mk([fav, plain]); d.toggleTradeOf(plain); t.eq('R5 a plain copy is marked at once', [d.calls.confirm.length, d.calls.patched], [0, [[2, { forTrade: true }]]]);
  const e = mk([fav, plain]); e.toggleTradeOf({ ...fav, forTrade: true }); t.eq('R5 unmarking is never held back', [e.calls.confirm.length, e.calls.patched], [0, [[1, { forTrade: false }]]]);
  const f = mk([fav, plain], { noNote: true }); f.toggleTradeOf(fav); t.ok('R5 without the helper (old context) it still marks', f.calls.patched.length === 1); }
// R6 unknown stars: the unticked row has the same name and CP and unknown stars, so a "& 3*" string could select it
{ const keeper = { idx: 'k', name: 'zubat', cp: 100, favorite: false }, other = { idx: 'o', name: 'zubat', cp: 100, favorite: false };
  const stars = p => (p.idx === 'k' ? 3 : null);
  const ctxK = mk([keeper, other], { keeperCandidates: () => [keeper], starsOf: stars }), rK = ctxK.buildKeeperBatches ? ctxK.buildKeeperBatches() : { batches: [], manual: [] };
  t.ok('R6 keeper strings: a batch never claims to select just the keeper when an unknown-star row would match', !rK.batches.some(b => /& 3\*/.test(b.text)) && rK.manual.length === 1, rK);
  const ctxT = mk([keeper, other], { transferCandidates: () => [{ p: keeper, soft: [] }], starsOf: stars, transferWhyRow: () => '' }), rT = ctxT.buildTransferBatches ? ctxT.buildTransferBatches() : { batches: [], manual: [] };
  t.ok('R6 transfer strings: the same', !rT.batches.some(b => /& 3\*/.test(b.text)) && rT.manual.length === 1, rT);
  const fine = { idx: 'f', name: 'zubat', cp: 100 }, ctxF = mk([keeper, fine], { keeperCandidates: () => [keeper], starsOf: p => (p.idx === 'k' ? 3 : 0) }), rF = ctxF.buildKeeperBatches();
  t.ok('R6 a known, different star count is not a block (the string still works)', rF.batches.length === 1 && rF.manual.length === 0, rF); }
t.exit();
