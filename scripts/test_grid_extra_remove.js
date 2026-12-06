#!/usr/bin/env node
/**
 * test_grid_extra_remove.js - "Check against the game": the rows of "In the app, not in the game" carry a Search and a Remove button.
 *   T1 every extra row has the in-game search for exactly that Pokemon (the gridStrings format) and the roster idx a Remove takes
 *   T2 Remove asks first (title, name and CP), then removes the row, offers Undo, and the row leaves the sheet; Undo brings both back
 *   T3 twins: one row goes (the one with the fewest details), the confirm says so, the other stays
 *   T4 the incomplete-scan warning is in the confirm only when the scan was incomplete
 *   T5 the pairs section is renamed; there is no remove-all; the template has the 44px, aria-labelled buttons
 *   T6 a sheet without extra rows is unchanged, and a context without the new helpers still builds the sheet
 * USAGE: node scripts/test_grid_extra_remove.js
 * GRID_SRC=<path> points it at another copy of the source (used to prove the tests fail on the old one).
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.GRID_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const t = checker(), eq = t.eq, ok = t.ok;
const REAL = ['costumeNorm', 'gridReconcile', 'gridStrings', 'gridSheet', 'askRemoveGridExtra', 'removeGridExtra', 'removePokemon', 'offerUndo', 'performUndo'];
function makeCtx(roster, skip) {
  const calls = { confirm: [], closed: 0, copied: [] };
  const ctx = {
    calls, mechanics: loadMechanics(), state: { removedIds: [], gridRes: null, undoLabel: '' },
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    askConfirm(o) { calls.confirm.push(o); }, closeConfirm() { calls.closed++; }, pushNow() {}, haptic() {}, copyText(x, k) { calls.copied.push([x, k]); },
    effectiveRosterForMatch() { const gone = new Set(this.state.removedIds); return roster.filter(p => !gone.has(p.idx)); }
  };
  REAL.forEach(n => { if (skip && skip.includes(n)) return; const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const mon = (idx, name, cp, o) => ({ idx, name, cp, ...o });
const sheetOf = c => c.gridSheet(c.state.gridRes, c.effectiveRosterForMatch());
const extraOf = sh => sh.sections.find(s => s.key === 'extra');
function start(roster, reads, head, extra) {
  const c = makeCtx(roster);
  c.state.gridRes = c.gridReconcile(reads, roster, head);
  Object.assign(c.state.gridRes, { gaps: 0, failed: 0 }, extra || {});
  return c;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { ok(name + ' ran without error', false, e.stack); } };
const full = [mon(1, 'Feebas', 109), mon(2, 'Pidgey', 300), mon(3, 'Noivern', 2876)];
const game = [{ name: 'Feebas', cp: 109 }];

guarded('rows', () => {
  const c = start(full, game, { n: 1, max: 9 });
  const x = extraOf(sheetOf(c));
  ok('T1 the extra section has items', x && Array.isArray(x.items) && x.items.length === 2);
  eq('T1 text, search string and idx per row', ((x || {}).items || []).map(i => [i.text, i.search, i.idx]), [['Noivern CP 2876', 'noivern & cp2876', 3], ['Pidgey CP 300', 'pidgey & cp300', 2]]);
  eq('T1 the plain rows are kept as before', x.rows, ['Noivern CP 2876', 'Pidgey CP 300']);
  const nick = start([mon(1, 'Farfetch’d', 400)], [], { n: 0, max: 9 });
  const ni = extraOf(sheetOf(nick));
  eq('T1 a name that cannot be typed has no search string', ((ni || {}).items || []).map(i => i.search), ['']);
});

guarded('remove and undo', () => {
  const c = start(full, game, { n: 1, max: 9 });
  const it = extraOf(sheetOf(c)).items.find(i => i.name === 'Pidgey');
  c.askRemoveGridExtra(it);
  eq('T2 it asks first, nothing is removed yet', [c.calls.confirm.length, c.state.removedIds], [1, []]);
  const q = c.calls.confirm[0] || { actions: [] };
  eq('T2 the title', q.title, 'Remove this entry?');
  ok('T2 the text names the Pokemon and its CP', /Pidgey CP 300/.test(q.message));
  ok('T2 no warning on a complete scan', !/incomplete/.test(q.message));
  eq('T2 one action: Remove (cancel is the sheet\'s own)', q.actions.map(a => a.label), ['REMOVE']);
  q.actions[0].run();
  eq('T2 Pidgey is removed', c.state.removedIds, [2]);
  eq('T2 Undo is offered with the name', c.state.undoLabel, 'Removed Pidgey');
  const after = extraOf(sheetOf(c));
  eq('T2 the row left the sheet', after.items.map(i => i.text), ['Noivern CP 2876']);
  eq('T2 the app count dropped by one', c.state.gridRes.count.app, 2);
  c.performUndo();
  eq('T2 Undo restores the Pokemon', c.state.removedIds, []);
  eq('T2 Undo restores the row', extraOf(sheetOf(c)).items.map(i => i.text), ['Noivern CP 2876', 'Pidgey CP 300']);
  eq('T2 and the count', c.state.gridRes.count.app, 3);
  clearTimeout(c._undoTimer);
});

guarded('twins', () => {
  const roster = [mon(1, 'Feebas', 109), mon(5, 'Pidgey', 300, { weight: '1.5kg', height: '0.3m', quickMove: 'Tackle' }), mon(6, 'Pidgey', 300), mon(7, 'Pidgey', 300, { quickMove: 'Gust' })];
  const c = makeCtx(roster);
  c.state.gridRes = { extraInApp: [{ name: 'Pidgey', cp: 300 }], missingInApp: [], misreads: [], pairs: [], ambiguous: [], nameCheck: [], unconfirmed: [], find: [], game: [], gaps: 0, failed: 0, count: { read: 1, header: 1, max: 9, short: 0, app: 4, noCp: 0 } };
  const it = extraOf(sheetOf(c)).items[0];
  eq('T3 the row with no details is picked', it.idx, 6);
  eq('T3 the row shows the twin count', it.text, 'Pidgey CP 300 (3 in the app)');
  c.askRemoveGridExtra(it);
  ok('T3 the confirm says only one goes', /3 of them.*Only one is removed/.test(c.calls.confirm[0].message));
  c.calls.confirm[0].actions[0].run();
  eq('T3 exactly one row removed', c.state.removedIds, [6]);
  const again = extraOf(sheetOf(c)).items[0];
  eq('T3 the other twins stay listed, count down by one', [again.text, again.idx], ['Pidgey CP 300 (2 in the app)', 7]);
  clearTimeout(c._undoTimer);
});

guarded('incomplete', () => {
  const ask = (head, extra) => { const c = start(full, game, head, extra); c.askRemoveGridExtra(extraOf(sheetOf(c)).items[0]); return c.calls.confirm[0].message; };
  const W = /The scan was incomplete, so this Pokemon may just be unread\. Search it in the game before removing\./;
  ok('T4 short tiles', W.test(ask({ n: 5, max: 9 })));
  ok('T4 a gap', W.test(ask({ n: 1, max: 9 }, { gaps: 1 })));
  ok('T4 a failed frame', W.test(ask({ n: 1, max: 9 }, { failed: 1 })));
  ok('T4 an unconfirmed tile', W.test(ask({ n: 1, max: 9 }, { unconfirmed: [{ name: 'Zubat', cp: 5 }] })));
  ok('T4 a complete scan has no warning', !/incomplete/.test(ask({ n: 1, max: 9 })));
});

guarded('labels', () => {
  const c = start(full, game, { n: 1, max: 9 });
  const p = c.gridSheet({ ...c.state.gridRes, pairs: [{ name: 'Zubat', game: 55, app: 40 }] }).sections.find(s => s.key === 'pairs');
  eq('T5 pairs title', p.title, 'Same species, different CP');
  eq('T5 pairs note', p.note, 'The grid cannot tell a power-up from a misread tile. Check in the game; import again to update.');
  const tpl = SRC.slice(SRC.indexOf('data-grid-sheet'), SRC.indexOf('data-grid-section="strings"'));
  ok('T5 the template has no remove-all', !/remove all|remove every/i.test(tpl));
  ok('T5 Search and Remove buttons are 44px with aria-labels', /data-grid-extra[\s\S]*aria-label="\{\{ it\.searchAria \}\}"[^>]*min-height:44px[\s\S]*aria-label="\{\{ it\.removeAria \}\}"[^>]*min-height:44px/.test(tpl));
  ok('T5 the labels read Remove <name> CP <cp> and Copy search for <name> CP <cp>', /searchAria: 'Copy search for ' \+ it\.name \+ ' CP ' \+ it\.cp/.test(SRC) && /removeAria: 'Remove ' \+ it\.name \+ ' CP ' \+ it\.cp/.test(SRC));
  ok('T5 Search copies the row\'s own string', /onSearch: \(\) => this\.copyText\(it\.search,/.test(SRC));
  ok('T5 the search-strings help uses the new title', /under In the game, Same species, different CP and Same name/.test(SRC));
});

guarded('unchanged', () => {
  const roster = [mon(1, 'Feebas', 109)];
  const c = start(roster, [{ name: 'Feebas', cp: 109 }], { n: 1, max: 9 });
  const sh = sheetOf(c);
  ok('T6 no extra section, no items anywhere', !extraOf(sh) && !sh.sections.some(s => s.items));
  const bare = makeCtx(full, ['askRemoveGridExtra', 'removeGridExtra']);
  bare.state.gridRes = bare.gridReconcile(game, full, { n: 1, max: 9 });
  let sheet = null; try { sheet = bare.gridSheet(bare.state.gridRes); } catch (e) { sheet = null; }
  ok('T6 a context without the new helpers or the roster still builds the sheet', !!sheet && extraOf(sheet).rows.length === 2);
  ok('T6 and its rows have no Remove', !!sheet && extraOf(sheet).items.every(i => i.idx == null));
});
t.exit();
