#!/usr/bin/env node
/**
 * test_bulk_misread_copies.js - Bulk Update, "LOOKS LIKE A MISREAD COPY": a bare IV-video row (no IV, no moves/size) one digit off another row of
 * the same species and HP, where that other row is the more plausible one.
 *   M1 the owner's real examples (Noivern 2838/2828, Kingdra 2685/2635, Pawniard 1144/1146, Aron 268/267) are listed; Feebas 111/115 (HP differs) is not
 *   M2 Scyther 1110 vs 1197 (more than one digit) is not listed
 *   M3 a hand-entered / detail-video row, a row with an IV, a locked row (favourite, lucky, shiny) is never listed
 *   M4 two possible twins, a twin that is no more plausible, a different form: not listed
 *   M5 remove one / remove all: removedIds only (no candy), one undo offer, the confirm sheet for the bulk button
 * USAGE: node scripts/test_bulk_misread_copies.js     SCOUT_SRC=<path> runs it on another copy of the source (to prove it fails on the old one)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const NAMES = ['misreadCopyFind', 'misreadCopyPlan', 'misreadCopyCount', 'misreadCopyRemove', 'misreadCopyAsk', 'misreadCopyVals'];
function mk(state) {
  const calls = { confirm: [], undo: [], removed: [], pushed: 0 };
  const ctx = { calls, state: { roster: [], addedPokemon: [], ivOverrides: {}, removedIds: [], candyInventory: {}, ...state },
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    askConfirm(o) { calls.confirm.push(o); }, closeConfirm() {}, bulkAnimateOut(k, c) { c(); }, pushNow() { calls.pushed++; }, haptic() {},
    offerUndo(label, keys) { calls.undo.push({ label, keys, snap: keys.map(k => this.state[k]) }); } };
  ctx.removePokemon = function (idx) { this.setState({ removedIds: [...new Set([...this.state.removedIds, idx])] }); };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const have = c => typeof c.misreadCopyPlan === 'function';
const names = c => have(c) ? c.misreadCopyPlan().map(x => x.name + ' ' + x.cp) : ['MISSING'];
// bare = what addIvOnlyPokemon makes; twin = the real row (moves and size read)
const bare = (n, cp, hp, o) => ({ idx: 'video-' + n + cp, name: n, cp, hp, atkIV: null, defIV: null, staIV: null, quickMove: null, chargeMove: null, weight: null, height: null, favorite: false, lucky: false, shiny: false, shadowPurified: '0', ...o });
const twin = (n, cp, hp, o) => ({ idx: 'r-' + n + cp, name: n, cp, hp, quickMove: 'Fury Cutter', weight: 8.1, atkIV: null, ...o });
const stateOf = (pairs, extra) => ({ roster: pairs.map(p => p[1]), addedPokemon: pairs.map(p => p[0]), ...extra });

const REAL = [['Noivern', 2838, 2828, 169], ['Kingdra', 2685, 2635, 155], ['Pawniard', 1144, 1146, 99], ['Aron', 268, 267, 57]];
REAL.forEach(([n, bad, good, hp]) => {
  const c = mk(stateOf([[bare(n, bad, hp), twin(n, good, hp)]]));
  t.eq('M1 ' + n + ' ' + bad + ' vs ' + good + ' is listed', names(c), [n + ' ' + bad]);
});
t.eq('M1 Feebas 111/51 vs 115/50 (HP differs) is not listed', names(mk(stateOf([[bare('Feebas', 111, 51), twin('Feebas', 115, 50)]]))), []);
t.eq('M1 a twin with only an IV (no moves) counts', names(mk(stateOf([[bare('Aron', 268, 57), twin('Aron', 267, 57, { quickMove: null, weight: null, atkIV: 6, defIV: 6, staIV: 15 })]]))), ['Aron 268']);
t.eq('M2 Scyther 1110 vs 1197 is not listed', names(mk(stateOf([[bare('Scyther', 1110, 99), twin('Scyther', 1197, 99)]]))), []);
const one = (b, tw) => names(mk(stateOf([[b, tw]])));
t.eq('M3 a detail-video row (moves read) is not listed', one(bare('Noivern', 2838, 169, { quickMove: 'Air Slash' }), twin('Noivern', 2828, 169)), []);
t.eq('M3 a hand-entered row (not a video id) is not listed', one(bare('Noivern', 2838, 169, { idx: 'ocr-1' }), twin('Noivern', 2828, 169)), []);
t.eq('M3 a row with an IV is not listed', one(bare('Noivern', 2838, 169, { atkIV: 1, defIV: 2, staIV: 3 }), twin('Noivern', 2828, 169)), []);
['favorite', 'lucky', 'shiny'].forEach(k => t.eq('M3 a ' + k + ' row is not listed', one(bare('Noivern', 2838, 169, { [k]: true }), twin('Noivern', 2828, 169)), []));
t.eq('M3 an IV set on the row through an override is not listed', have(mk({})) ? mk(stateOf([[bare('Noivern', 2838, 169), twin('Noivern', 2828, 169)]], { ivOverrides: { 'video-Noivern2838': { atkIV: 4, defIV: 5, staIV: 6 } } })).misreadCopyPlan().length : -1, 0);
{ const c = mk({ roster: [bare('Noivern', 2838, 169), twin('Noivern', 2828, 169)], addedPokemon: [] }); t.eq('M3 a roster row (not added by an import) is not listed', names(c), []); }
t.eq('M4 two possible twins: not listed', names(mk({ roster: [twin('Noivern', 2828, 169), twin('Noivern', 2848, 169, { idx: 'r2' })], addedPokemon: [bare('Noivern', 2838, 169)] })), []);
t.eq('M4 a twin with no IV, moves or size is no more plausible', one(bare('Noivern', 2838, 169), twin('Noivern', 2828, 169, { quickMove: null, weight: null })), []);
t.eq('M4 a different form is not a twin', one(bare('Raticate', 500, 100, { form: 'alola' }), twin('Raticate', 506, 100)), []);
t.eq('M4 an already removed twin leaves nothing to pair', names(mk(stateOf([[bare('Noivern', 2838, 169), twin('Noivern', 2828, 169)]], { removedIds: ['r-Noivern2828'] }))), []);

{
  const c = mk(stateOf([[bare('Noivern', 2838, 169), twin('Noivern', 2828, 169)], [bare('Kingdra', 2685, 155), twin('Kingdra', 2635, 155)]]));
  if (have(c)) {
    const v = c.misreadCopyVals();
    t.eq('M5 vals: two rows, label', [v.hasMisreadCopies, v.misreadCopyRows.length, v.misreadCopyLabel], [true, 2, 'Remove all 2']);
    v.misreadCopyRows[0].onRemove();
    t.eq('M5 remove one: only that row, offer to undo', [c.state.removedIds, c.calls.undo.length, c.calls.undo[0].keys, c.state.candyInventory], [['video-Kingdra2685'], 1, ['removedIds'], {}]);
    c.state.removedIds = c.calls.undo[0].snap[0];   // what Undo restores
    t.eq('M5 undo brings the row back into the list', c.misreadCopyPlan().length, 2);
    v.onRemoveMisreadCopies();
    t.eq('M5 remove all asks first and removes nothing yet', [c.calls.confirm.length, c.state.removedIds], [1, []]);
    c.calls.confirm[0].actions[0].run();
    t.eq('M5 remove all: both rows, one undo offer, still no candy', [c.state.removedIds.sort(), c.calls.undo.length, c.state.candyInventory], [['video-Kingdra2685', 'video-Noivern2838'], 2, {}]);
    t.eq('M5 nothing left to list', c.misreadCopyPlan().length, 0);
  } else t.ok('M5 helpers exist', false);
}
t.exit();
