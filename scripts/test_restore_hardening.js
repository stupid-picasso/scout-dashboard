#!/usr/bin/env node
/**
 * test_restore_hardening.js - a malformed backup is refused with a clear message and leaves the app untouched; roster rows that are not objects are dropped.
 *   H1 roster:[null,1,"x",{}] -> only the object row is restored; sanitizeRoster drops non-objects
 *   H2 {roster:{a:1},addedPokemon:[]}, roster:"abc", events:7: error shown, no restorePending, nothing applied
 *   H3 a good backup still restores (roster, addedPokemon, events)
 *   H4 confirmRestore refuses a malformed pending backup (snapshot data) before touching anything
 * USAGE: node scripts/test_restore_hardening.js
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const mm = new RegExp('\\n  (?:get )?' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!mm) return null;
  const open = mm.index + mm[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mm[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function getter(name) {
  const i = SRC.indexOf('\n  get ' + name + '() {');
  if (i < 0) throw new Error('no getter ' + name);
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(SRC.slice(open + 1, j));
}
function app() {
  const c = { state: { roster: [{ name: 'Old' }], addedPokemon: [], events: [{ id: 'old' }], restorePending: null, backupError: '', csvNotice: '' }, snapshots: 0, pushes: 0 };
  ['onRestoreFile', 'confirmRestore', 'restoreClean', 'sanitizeRoster', 'dataFields', 'unpackCloudBlob', 'normalizeCandyInventory'].forEach(n => { const f = method(n); if (f) c[n] = f.bind(c); });
  ['SYNC_SCHEMA', 'SYNCED_STATE_KEYS', 'RESTORE_EXCLUDED_KEYS', 'PACKED_KEYS'].forEach(n => Object.defineProperty(c, n, { get: getter(n).bind(c) }));
  c.normalizeCandyInventory = c.normalizeCandyInventory || (v => v);
  c.sanitizeRoster = c.sanitizeRoster;
  c.setState = function (u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); };
  c.autoSnapshot = function () { this.snapshots++; };
  c.pushNow = function () { this.pushes++; };
  c.allowErase = function () {};
  return c;
}
function pick(c, obj) {
  const FR = global.FileReader;
  global.FileReader = class { readAsText() { this.result = JSON.stringify(obj); this.onload(); } };
  try { c.onRestoreFile({ target: { files: [{ name: 'b.json' }], value: 'x' } }); } finally { global.FileReader = FR; }
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.stack || e.message); } };
guarded('H1', () => {
  const c = app();
  pick(c, { data: { roster: [null, 1, 'x', {}] } });
  t.eq('H1 only the object row is pending', [c.state.backupError, c.state.restorePending && c.state.restorePending.count], ['', 1]);
  c.confirmRestore();
  t.eq('H1 restored roster holds only objects', c.state.roster.every(p => p && typeof p === 'object') && c.state.roster.length, 1);
  t.eq('H1 sanitizeRoster drops non-objects', c.sanitizeRoster([null, 1, 'x', [], {}, { cp: NaN }]).length, 2);
});
guarded('H2', () => {
  [{ data: { roster: { a: 1 }, addedPokemon: [] } }, { data: { roster: 'abc' } }, { data: { roster: [{ name: 'X' }], events: 7 } }, { roster: { a: 1 }, addedPokemon: [] }, { roster: [], addedPokemon: 'x' }].forEach((bad, i) => {
    const c = app();
    pick(c, bad);
    t.ok('H2.' + i + ' error shown', /Could not read that backup/.test(c.state.backupError), c.state.backupError);
    t.eq('H2.' + i + ' nothing pending, nothing applied', [c.state.restorePending, c.state.roster.length, c.state.events.length, c.snapshots], [null, 1, 1, 0]);
  });
});
guarded('H3', () => {
  const c = app();
  pick(c, { data: { roster: [{ name: 'New', idx: 1 }], addedPokemon: [{ name: 'Add', idx: 2 }], events: [{ id: 'e' }] } });
  c.confirmRestore();
  t.eq('H3 a good backup restores', [c.state.roster.map(p => p.name), c.state.addedPokemon.map(p => p.name), c.state.events, c.state.backupError], [['New'], ['Add'], [{ id: 'e' }], '']);
});
guarded('H4', () => {
  const c = app();
  c.state.restorePending = { data: { roster: { a: 1 }, events: 7 }, count: 0, filename: 'snap' };
  c.confirmRestore();
  t.ok('H4 refused with a message', /Could not restore/.test(c.state.backupError), c.state.backupError);
  t.eq('H4 untouched, no snapshot taken', [c.state.restorePending, c.state.roster.length, c.state.events.length, c.snapshots, c.pushes], [null, 1, 1, 0, 0]);
});
t.exit();
