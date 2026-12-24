#!/usr/bin/env node
/**
 * test_import_safety.js - imports never add, revive or remove a Pokemon on their own.
 *   A  an IV import lists unmatched reads and adds them only on a tap; impossible IVs are not offered; a deleted one is offered for restore
 *   D  a deleted or transferred Pokemon stays deleted on a scan import and on a CSV import, and the skipped ones are listed
 *   G  the grid check offers a batch remove behind a confirm, undoable, never for rows as new as the check, nothing for an undated check
 * On the real method source of Scout Dashboard.dc.html, the real mechanics and pokemon-lazy.js's ScoutImport.
 * USAGE: node scripts/test_import_safety.js
 */
const fs = require('fs'), path = require('path');
const { loadMechanicsContext, checker } = require('./lib/testkit');
const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();
global.window = {};
global.setTimeout = () => 0;
new Function('window', fs.readFileSync(path.join(ROOT, 'pokemon-lazy.js'), 'utf8'))(global.window);
const S = global.window.ScoutImport;
function method(name) {
  const mm = new RegExp('\\n  (?:async )?' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!mm) return null;
  const open = mm.index + mm[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mm[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function app(state, extra) {
  const c = {
    mechanics: m, asked: null, undo: null,
    state: { roster: [], addedPokemon: [], removedIds: [], ivOverrides: {}, completedIds: [], transferQueue: [], candyInventory: {}, typeTable: {}, ...state },
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    askConfirm(o) { this.asked = o; }, closeConfirm() { this.asked = null; }, offerUndo(l, keys) { this.undo = keys; }, pushNow() {}, copyText() {},
    removeKeepNote: () => '', sanitizeRoster: r => r.map(p => ({ ...p })), haptic() {},
    effectiveRosterForMatch() { const rm = new Set(this.state.removedIds); return [...this.state.roster, ...this.state.addedPokemon].filter(p => !rm.has(p.idx)).map(p => ({ ...p, ...this.state.ivOverrides[p.idx] })); },
    ...extra
  };
  ['baseStatCandidates', 'gridStrings', 'gridSheet', 'mergeVideoImport', 'matchRecord', 'isRemoved', 'applyCsvImport'].forEach(n => { c[n] = method(n).bind(c); });
  return c;
}
const act = (c, re) => (c.asked ? c.asked.actions : []).find(a => re.test(a.label));
const mon = (idx, name, cp, o) => ({ idx, name, dex: m.resolveDexByName(name), form: '', cp, hp: 95, scanDate: '2026-12-01', ...o });
const turt = m.solveIVs(m.BASE_STATS[387], 648, 95)[0];
const read = o => ({ name: 'Turtwig', cp: 648, hp: 95, atkIV: turt.atkIV, defIV: turt.defIV, staIV: turt.staIV, ...o });
const run = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran', false, e.stack); } };

run('A', () => {
  const imp = method('importIvFromServer').toString();
  t.ok('A1 the IV import offers, it does not add', /ScoutImport\.offer\(this, summary\._ivOnly/.test(imp) && !/\) this\.addIvOnlyPokemon\(/.test(imp));
  let added = null;
  const c = app({ roster: [mon(1, 'Psyduck', 797, { hp: 102 })], removedIds: [1] }, { addIvOnlyPokemon: x => { added = x; } });
  const recon = [{ name: 'Turtwig', cp: 648, hp: 95, added: true }];
  const bad = read({ cp: 64 });
  S.offer(c, [read(), bad, read({ name: 'Psyduck', cp: 797, hp: 102 })], recon);
  t.eq('A2 nothing added before the tap', [added, recon[0].added], [null, false]);
  t.ok('A3 impossible IVs listed as not offered', /Not offered[^.]*Turtwig CP 64/.test(c.asked.message), c.asked.message);
  t.ok('A4 the deleted one is offered for restore, not for adding', !!act(c, /^RESTORE Psyduck/) && !!act(c, /^ADD 1 TO BOX/));
  act(c, /^ADD 1/).run();
  t.eq('A5 the tap adds only the possible, never-deleted read', added.map(x => x.cp), [648]);
  t.eq('A6 still deleted', c.state.removedIds, [1]);
});
run('D', () => {
  const c = app({ roster: [mon(1, 'Turtwig', 648)], removedIds: [1] }, {
    readItems: items => ({ items, heldNow: 0 }), solveIvs: () => null, ivPatchFor: () => ({ ivPatch: {}, ivNote: '' }), mergeCandy() {}, removedIdsWithout: (r, ids) => ids,
    diffRecord: () => [], updatePatch: () => ({}), commitImport(p) { this.setState(p); }, newRecord: (it, i) => ({ idx: 'video-9-' + i, ...it })
  });
  const sum = c.mergeVideoImport([{ name: 'Turtwig', cp: 648, hp: 95 }]);
  t.eq('D1 scan import: not re-added, not restored', [sum.inserted, sum.skipped, c.state.addedPokemon.length, c.state.removedIds], [0, 1, 0, [1]]);
  t.ok('D2 the skipped one is listed', /Turtwig CP 648/.test(c.asked && c.asked.message));
  act(c, /^RESTORE Turtwig/).run();
  t.eq('D3 restore only on the tap, undoable', [c.state.removedIds, c.undo], [[], ['removedIds']]);
  const d = app({ roster: [mon(1, 'Turtwig', 648), mon(2, 'Turtwig', 648), mon(3, 'Psyduck', 500)], removedIds: [2, 3] });
  d.applyCsvImport([mon(1, 'Psyduck', 500), mon(2, 'Turtwig', 648), mon(3, 'Turtwig', 648), mon(4, 'Eevee', 300)], [], 'new.csv', 3, false);
  t.eq('D4 CSV: the deleted copies stay deleted under their new rows', d.effectiveRosterForMatch().map(p => p.idx), [2, 4]);
  t.ok('D5 CSV lists them', /Psyduck CP 500/.test(d.asked && d.asked.message));
  t.ok('D6 the screenshot auto-add counts deleted rows as duplicates', /\(auto \|\| !this\.isRemoved\(p, removedSetNow\)\)/.test(SRC));
});
run('G', () => {
  const at = Date.parse('2026-12-18T18:52:24Z');
  const rows = [mon(1, 'Feebas', 109), mon(2, 'Zubat', 200), mon(3, 'Abra', 300, { scanDate: '2026-12-23' }), mon('video-' + (at + 5) + '-0', 'Pidgey', 50, { scanDate: null })];
  const res = { extraInApp: rows.map(p => ({ name: p.name, cp: p.cp })), missingInApp: [], pairs: [], ambiguous: [], nameCheck: [], find: [], game: [], count: { read: 9, header: 9, short: 0, app: 4 } };
  const c = app({ roster: rows, gridRes: res });
  const extraOf = () => S.sheet(c, c.state.gridRes).sections.find(x => x.key === 'extra');
  c._gridAt = 0;
  t.ok('G1 undated check: nothing is offered', extraOf().items.every(i => i.idx == null) && !extraOf().batch && /no date/.test(S.sheet(c, res).notes.join(' ')));
  c._gridAt = at;
  t.eq('G2 dated check: newer rows are listed, not offered', extraOf().items.filter(i => i.idx != null).map(i => i.name), ['Feebas', 'Zubat']);
  extraOf().batch();
  t.ok('G3 confirm with the search string, nothing removed yet', /Search feebas,zubat & cp109,cp200/.test(c.asked.message) && !c.state.removedIds.length, c.asked.message);
  act(c, /REMOVE THESE 2/).run();
  t.eq('G4 removes those two, undoable', [c.state.removedIds, c.undo, c.state.gridRes.extraInApp.map(x => x.name)], [[1, 2], ['removedIds', 'gridRes'], ['Abra', 'Pidgey']]);
});
t.exit();
