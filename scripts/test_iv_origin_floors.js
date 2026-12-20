#!/usr/bin/env node
/**
 * test_iv_origin_floors.js - how a Pokemon was obtained narrows its IVs (lucky 12, purified 2, optional caughtHow), never touching measured IVs.
 *   O1 ivFloorForOrigin values (wild 0, weather 4, hatched/raid/research 10, trade 1/2/3/5, lucky 12, purified 2; unknown 0; the highest wins)
 *   O2 pruneByIvFloor keeps only spreads whose three IVs meet the floor and never edits one
 *   O3 floorCands prunes only a row with a known origin, never down to nothing; setCaughtHow narrows a candidate range and never edits measured IVs
 *   O4 a measured spread below the row's floor is flagged (note text) and left as it was
 *   O5 caughtHow round-trips: CSV export/import (extra column only when used), restore (unknown values dropped), cloud blob
 * USAGE: node scripts/test_iv_origin_floors.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');
const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
const { m } = loadMechanicsContext();

// O1
const fl = typeof m.ivFloorForOrigin === 'function' ? m.ivFloorForOrigin : () => 'missing';
t.eq('O1 unknown origin', [fl({}), fl(), fl({ caughtHow: 'nope' })], [0, 0, 0]);
t.eq('O1 wild / weather / floor10', ['wild', 'wildWeather', 'floor10'].map(k => fl({ caughtHow: k })), [0, 4, 10]);
t.eq('O1 trade levels', ['tradeGood', 'tradeGreat', 'tradeUltra', 'tradeBest'].map(k => fl({ caughtHow: k })), [1, 2, 3, 5]);
t.eq('O1 lucky 12, purified 2, highest wins', [fl({ lucky: true }), fl({ purified: true }), fl({ purified: true, caughtHow: 'tradeBest' }), fl({ lucky: true, caughtHow: 'floor10' })], [12, 2, 5, 12]);

// O2
const cs = [{ level: 5, atkIV: 15, defIV: 14, staIV: 12 }, { level: 6, atkIV: 15, defIV: 3, staIV: 15 }, { level: 7, atkIV: 12, defIV: 12, staIV: 12 }];
const frozen = JSON.stringify(cs);
const pr = typeof m.pruneByIvFloor === 'function' ? m.pruneByIvFloor : () => [];
t.eq('O2 floor 12 keeps the two that meet it', pr(cs, 12).map(c => c.level), [5, 7]);
t.eq('O2 floor 0 keeps all', pr(cs, 0).length, 3);
t.eq('O2 candidates unchanged', JSON.stringify(cs), frozen);

// the real app methods
function method(name) {
  const mm = new RegExp('\\n  (?:get )?' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!mm) return null;
  const open = mm.index + mm[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mm[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const NAMES = ['caughtHowOptions', 'caughtHowKey', 'originFloorOf', 'floorCands', 'floorNote', 'setCaughtHow', 'isPurified', 'ivsOf', 'restoreClean', 'dataFields', 'csvExtraFields',
  'splitCsvLine', 'CSV_HEADER_FIELDS', 'parseCSV', 'validateImportRows', 'importCsvText', 'applyCsvImport', 'sanitizeRoster', 'exportCsv',
  'buildCloudBlob', 'unpackCloudBlob', 'chunkString', 'lzPack', 'lzUnpack', 'packText', 'unpackText'];
const Sim = function () { NAMES.forEach(n => { const f = method(n); if (f) this[n] = f.bind(this); }); };
function app(state) {
  const c = new Sim();
  c.state = { roster: [], removedIds: [], ivOverrides: {}, completedIds: [], transferQueue: [], addedPokemon: [], ...(state || {}) };
  c.mechanics = m;
  ['SYNC_SCHEMA', 'RESTORE_EXCLUDED_KEYS', 'PACKED_KEYS'].forEach(n => { const mm = new RegExp('\\n  get ' + n + '\\(\\) \\{').exec(SRC); let i = mm.index + mm[0].length - 1, d = 0, j = i; for (; j < SRC.length; j++) { if (SRC[j] === '{') d++; else if (SRC[j] === '}' && --d === 0) break; } Object.defineProperty(c, n, { get: new Function(SRC.slice(i + 1, j)).bind(c) }); });
  c.patches = [];
  c.haptic = () => {};
  c.patchMon = function (idx, patch) { this.patches.push([idx, patch]); };
  c.baseStatCandidates = p => (m.BASE_STATS[p.dex] ? [{ base: m.BASE_STATS[p.dex], form: '' }] : []);
  c.setState = function (p) { Object.assign(this.state, typeof p === 'function' ? p(this.state) : p); };
  c.askConfirm = function (o) { this.confirm = o; };
  c.closeConfirm = function () {};
  c.effectiveRosterForMatch = function () { return this.state.roster; };
  c.candyStockFor = p => ({ candy: p.candy != null ? p.candy : null, xlCandy: null });
  c.saveTextFile = function (name, text) { this.saved = { name, text }; return Promise.resolve(); };
  return c;
}
const a = app();
const plain = { idx: 'a', name: 'Pidgey', dex: 16 };
const A = c => ({ atkIV: c[0], defIV: c[1], staIV: c[2] });
t.eq('O3 helper methods exist', typeof a.floorCands, 'function');
if (typeof a.floorCands === 'function') {
  t.eq('O3 unknown origin: nothing pruned', a.floorCands(plain, cs).length, 3);
  t.eq('O3 lucky row: pruned to 12+', a.floorCands({ ...plain, lucky: true }, cs).map(c => c.level), [5, 7]);
  t.eq('O3 purified row (shadowPurified 2): floor 2 keeps all of these', a.floorCands({ ...plain, shadowPurified: '2' }, cs).length, 3);
  t.eq('O3 caughtHow floor10 prunes', a.floorCands({ ...plain, caughtHow: 'floor10' }, cs).map(c => c.level), [5, 7]);
  t.eq('O3 never prunes to nothing', a.floorCands({ ...plain, lucky: true }, [cs[1]]).length, 1);
  t.eq('O3 candidates unchanged', JSON.stringify(cs), frozen);
  // a real CP/HP: Pidgey 12/13/9 at level 20 range, lucky narrows
  const base = m.BASE_STATS[16];
  const all = m.solveIVs(base, m.cpFor(base, [14, 13, 12], 15), m.hpFor(base, 12, 15));
  const luckyRow = a.floorCands({ ...plain, lucky: true }, all);
  t.ok('O3 lucky prunes a real solve', luckyRow.length < all.length && luckyRow.every(c => c.atkIV >= 12 && c.defIV >= 12 && c.staIV >= 12), [all.length, luckyRow.length]);
  // setCaughtHow: narrows an unmeasured range row; a measured row only gets the field
  const rng = { idx: 'r', name: 'Pidgey', dex: 16, cp: m.cpFor(base, [14, 13, 12], 15), hp: m.hpFor(base, 12, 15), atkIV: null, defIV: null, staIV: null, ivRange: m.candidateRange(all), ivCandidates: all.length, lucky: true };
  a.setCaughtHow(rng, 'tradeBest');
  const p1 = a.patches.pop()[1];
  t.eq('O3 setCaughtHow stores the value', p1.caughtHow, 'tradeBest');
  t.ok('O3 setCaughtHow narrows the range of an unmeasured row', p1.ivCandidates != null && p1.ivCandidates < all.length, p1);
  const meas = { idx: 'm', name: 'Pidgey', dex: 16, cp: rng.cp, hp: rng.hp, atkIV: 1, defIV: 2, staIV: 3, ivMeasured: true, lucky: true };
  a.setCaughtHow(meas, 'floor10');
  t.eq('O3 a measured row gets only caughtHow', a.patches.pop()[1], { caughtHow: 'floor10' });
  a.setCaughtHow(rng, 'bogus');
  t.eq('O3 an unknown value clears it', a.patches.pop()[1].caughtHow, null);
  // O4
  t.ok('O4 measured 1/2/3 on a lucky row is flagged', /suspect/.test(a.floorNote(meas, [1, 2, 3])), a.floorNote(meas, [1, 2, 3]));
  t.eq('O4 no flag without a known origin', a.floorNote(plain, [1, 2, 3]), '');
  t.eq('O4 no flag when the floor is met', a.floorNote(meas, [12, 13, 15]), '');
  t.eq('O4 the row is unchanged', [meas.atkIV, meas.defIV, meas.staIV], [1, 2, 3]);
}

// O5
const row = (o) => ({ idx: 'x', name: 'Pidgey', form: '', dex: 16, gender: 'M', cp: 300, hp: 50, atkIV: 12, defIV: 13, staIV: 14, ivAvg: 87, lvlMin: 12, lvlMax: 12,
  quickMove: 'Tackle', chargeMove: 'Air Cutter', chargeMove2: null, scanDate: '2026-12-07', catchDate: '2026-01-02', weight: '1.5kg', height: '0.3m', lucky: false, shadowPurified: '0',
  favorite: false, shiny: false, dust: 1000, candy: 25, xlCandy: null, type1: 'Normal', type2: 'Flying', great: {}, ultra: {}, little: {}, ...o });
const importText = (c, text) => { c.importCsvText(text, 'x.csv'); if (c.confirm) { c.confirm.actions[0].run(); c.confirm = null; } };
const withHow = app({ roster: [row({ idx: 'r0', caughtHow: 'tradeBest' }), row({ idx: 'r1', name: 'Zubat', dex: 41 })] });
withHow.exportCsv();
const csv = withHow.saved ? withHow.saved.text : '';
const header = csv.replace(/^\uFEFF/, '').split('\r\n')[0].split(',');
t.ok('O5 CSV adds a Caught How column after the existing 48', header.length > 48 && header.indexOf('Caught How') >= 48, header.length);
const back = app(); importText(back, csv);
t.eq('O5 CSV round trip keeps caughtHow (and leaves the unset row unset)', back.state.roster.map(p => p.caughtHow), ['tradeBest', undefined]);
const none = app({ roster: [row({ idx: 'r0' })] }); none.exportCsv();
t.eq('O5 no row uses it: 48 columns', none.saved.text.replace(/^\uFEFF/, '').split('\r\n')[0].split(',').length, 48);
const tolerant = csv.replace('tradeBest', ' Trade-Best '); const tb = app(); importText(tb, tolerant);
t.eq('O5 CSV parse is tolerant of case and spacing', tb.state.roster[0].caughtHow, 'tradeBest');
const junk = csv.replace('tradeBest', 'whatever'); const jb = app(); importText(jb, junk);
t.eq('O5 an unknown CSV value is ignored', jb.state.roster[0].caughtHow, undefined);
const rc = app();
const r = rc.restoreClean({ roster: [row({ idx: 'a', caughtHow: 'wild' }), row({ idx: 'b', caughtHow: 'moon' })], addedPokemon: [row({ idx: 'c', caughtHow: 7 })], ivOverrides: { a: { caughtHow: 'floor10' }, b: { caughtHow: 'x' } } });
t.eq('O5 restore keeps known values and drops unknown ones', r.data ? [r.data.roster[0].caughtHow, r.data.roster[1].caughtHow, r.data.addedPokemon[0].caughtHow, r.data.ivOverrides.a.caughtHow, r.data.ivOverrides.b.caughtHow] : r, ['wild', undefined, undefined, 'floor10', undefined]);
t.eq('O5 the rest of a restored row is unchanged', r.data && r.data.roster[1].name, 'Pidgey');
const cl = app({ roster: [row({ idx: 'r0' })], ivOverrides: { r0: { caughtHow: 'tradeUltra' } } });
try {
  const blob = JSON.parse(JSON.stringify(cl.buildCloudBlob()));
  const got = cl.unpackCloudBlob(blob);
  t.eq('O5 the cloud blob carries caughtHow', got.ivOverrides && got.ivOverrides.r0 && got.ivOverrides.r0.caughtHow, 'tradeUltra');
} catch (e) { t.ok('O5 cloud blob round trip ran', false, e.message); }
t.exit();
