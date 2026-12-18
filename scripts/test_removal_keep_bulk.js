#!/usr/bin/env node
/**
 * test_removal_keep_bulk.js - the bulk "Remove all N misread copies" confirm names the rows the app would keep (count + first names with reasons).
 * Removal and Undo are unchanged; with no keep reason the text has no note; without the helper (old fake context) it still asks.
 * USAGE: node scripts/test_removal_keep_bulk.js     RKB_SRC=<path> runs it on another copy of the source (proves it fails on origin/main)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.RKB_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function mk(roster, noNote) {
  const c = { confirm: [], removed: [], undo: 0, state: { removedIds: [] } };
  const ctx = { c, state: c.state, misreadCopyPlan: () => roster.map(p => ({ idx: p.idx, name: p.name })),
    setState(u, cb) { Object.assign(this.state, u); if (cb) cb(); },
    askConfirm(o) { c.confirm.push(o); }, closeConfirm() {}, bulkAnimateOut(k, f) { f(); }, pushNow() {}, haptic() {},
    offerUndo() { c.undo++; }, removePokemon(i) { c.removed.push(i); },
    effectiveRosterForMatch() { return roster; }, keepContext(r) { return { roster: r }; }, tradeKeepReasons(p) { return p.favorite ? ['Favourite'] : p.shiny ? ['Shiny'] : []; } };
  ['removeKeepNote', 'misreadCopyAsk', 'misreadCopyRemove'].forEach(n => { ctx[n] = method(n).bind(ctx); });
  if (noNote) delete ctx.removeKeepNote;
  return ctx;
}
const R = [{ idx: 1, name: 'Garchomp', favorite: true }, { idx: 2, name: 'Zubat' }, { idx: 3, name: 'Onix', shiny: true }];
{ const x = mk(R); x.misreadCopyAsk(); const m = x.c.confirm[0].message;
  t.ok('B1 bulk confirm names the count and the kept rows with reasons', /would keep 2 of these: Garchomp \(Favourite\); Onix \(Shiny\)/.test(m), m);
  t.ok('B1 nothing removed before the tap', x.c.removed.length === 0 && x.state.removedIds.length === 0);
  x.c.confirm[0].actions[0].run();
  t.eq('B1 removal unchanged: all rows removed once, with Undo', [x.state.removedIds, x.c.undo, x.c.confirm.length], [[1, 2, 3], 1, 1]); }
{ const x = mk([R[1]]); x.misreadCopyAsk(); t.ok('B2 no reason, no note', !/would keep/.test(x.c.confirm[0].message), x.c.confirm[0].message); }
{ const many = Array.from({ length: 7 }, (_, i) => ({ idx: i, name: 'M' + i, favorite: true })); const x = mk(many); x.misreadCopyAsk();
  t.ok('B3 many kept rows: first four named, the rest counted', /would keep 7 of these: M0 \(Favourite\); M1 \(Favourite\); M2 \(Favourite\); M3 \(Favourite\); and 3 more/.test(x.c.confirm[0].message), x.c.confirm[0].message); }
{ const x = mk(R, true); x.misreadCopyAsk(); t.ok('B4 without the helper (old context) it still asks', x.c.confirm.length === 1 && /misread/.test(x.c.confirm[0].title)); }

t.exit();
