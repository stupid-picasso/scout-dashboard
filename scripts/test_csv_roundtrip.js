#!/usr/bin/env node
/**
 * test_csv_roundtrip.js - the app can re-import its OWN CSV export (Scout Dashboard.dc.html: exportCsv -> importCsvText).
 *   R1 the export (48 columns, also has "Pokemon Number") is detected by header NAMES, not by column count
 *   R2 every field the export writes survives export -> import -> export (name, form, CP/HP, IVs, shiny, lucky, shadow, purified,
 *      favourite, catch date, moves, dust, candy, types, league ranks...)
 *   R3 a real Poke Genie 47-column file is still read by position (scripts/fixtures/qa_roster.csv, smoke.csv)
 *   R4 the notice tells the owner the file is the app's own export
 *   R5 the owner's real export (read from OWNER_CSV or the default upload path, never committed): 202 favourites, 47 shiny
 * USAGE: node scripts/test_csv_roundtrip.js     SCOUT_SRC=<path> runs it on another copy of the source
 *        OWNER_CSV=<path> points R5 at the real file (skipped with a message when it is missing)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();

function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) throw new Error('no method ' + name);
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
// A fake app context holding the real CSV methods; setState writes straight into state.
function app(state) {
  const c = { state: { roster: [], removedIds: [], ivOverrides: {}, completedIds: [], transferQueue: [], addedPokemon: [], ...(state || {}) }, saved: null, noticeTimers: 0 };
  ['splitCsvLine', 'CSV_HEADER_FIELDS', 'parseCSV', 'validateImportRows', 'importCsvText', 'applyCsvImport', 'sanitizeRoster', 'exportCsv'].forEach(n => { c[n] = method(n).bind(c); });
  c.setState = function (p) { Object.assign(this.state, typeof p === 'function' ? p(this.state) : p); };
  c.askConfirm = function (o) { this.confirm = o; };
  c.closeConfirm = function () {};
  c.effectiveRosterForMatch = function () { return this.state.roster; };
  c.candyStockFor = function (p) { return { candy: p.candy != null ? p.candy : null, xlCandy: p.xlCandy != null ? p.xlCandy : null }; };
  c.saveTextFile = function (name, text) { this.saved = { name, text }; return Promise.resolve(); };
  return c;
}
const importText = (c, text, name) => { c.importCsvText(text, name || 'x.csv'); if (c.confirm) { c.confirm.actions[0].run(); c.confirm = null; } };
const exportText = c => { c.exportCsv(); return c.saved.text; };
const league = (rp, rn, sp, dc, cc, ev) => ({ rankPct: rp, rankNum: rn, statProd: sp, dustCost: dc, candyCost: cc, evolvesTo: ev });
const none = () => league(null, null, null, null, null, null);
const mon = (o) => ({ idx: 0, name: 'Pidgey', form: '', dex: 16, gender: 'M', cp: 300, hp: 50, ivAvg: 62.2, lvlMin: 12, lvlMax: 12, quickMove: 'Tackle', chargeMove: 'Air Cutter', chargeMove2: null,
  scanDate: '2026-12-07', catchDate: '2026-01-02', weight: '1.5kg', height: '0.3m', lucky: false, shadowPurified: '0', favorite: false, shiny: false, dust: 1000, candy: 25, xlCandy: null,
  type1: 'Normal', type2: 'Flying', great: none(), ultra: none(), little: none(), ...o });
const iv = (a, d, s) => ({ atkIV: a, defIV: d, staIV: s, ivAvg: Math.round((a + d + s) / 45 * 1000) / 10 });
const roster = [
  mon({ name: 'Altaria', dex: 334, cp: 1498, hp: 136, ...iv(4, 14, 11), ivMeasured: false, quickMove: 'Dragon Breath', chargeMove: 'Flamethrower', chargeMove2: 'Moonblast', type1: 'Dragon', type2: 'Flying', great: league(97.48, 120, 99.1, 10000, 25, 'Altaria'), ultra: league(90.8, 800, 95.5, 20000, 50, 'Altaria') }),
  mon({ name: 'Stunfisk', form: 'galarian', dex: 618, cp: 910, hp: 131, ...iv(13, 13, 15), ivMeasured: true, shiny: true, type1: 'Ground', type2: 'Steel' }),
  mon({ name: 'Skarmory', dex: 227, cp: 844, hp: 91, ...iv(15, 15, 15), ivMeasured: true, favorite: true, lucky: true, little: league(88.1, 40, 91.2, 5000, 12, null) }),
  mon({ name: 'Mewtwo', dex: 150, cp: 4000, hp: 200, ...iv(15, 14, 13), ivMeasured: true, ivManual: true, shadowPurified: '1', type1: 'Psychic', type2: null }),
  mon({ name: 'Machamp', dex: 68, cp: 2000, hp: 150, ...iv(10, 10, 10), ivMeasured: true, shadowPurified: '2', favorite: true, shiny: true, lucky: true, type1: 'Fighting', type2: null, xlCandy: 9 }),
  mon({ name: 'Farfetch\u2019d, "the duck"', dex: 83, cp: 500, hp: 70, atkIV: null, defIV: null, staIV: null, ivAvg: null, catchDate: null, quickMove: null, chargeMove: null, type1: 'Normal', type2: 'Flying', dust: null, candy: null }),
  mon({ name: 'Flab\u00e9b\u00e9', dex: 669, cp: 100, hp: 30, ...iv(0, 0, 0), ivMeasured: true, gender: 'F', type1: 'Fairy', type2: null })
].map((p, i) => ({ ...p, idx: 'r' + i }));

// What the export writes, as the importer should hand it back (null and '' are the same empty cell).
const E = v => (v === undefined || v === '' ? null : v);
const FIELDS = ['name', 'form', 'dex', 'gender', 'cp', 'hp', 'atkIV', 'defIV', 'staIV', 'ivAvg', 'lvlMin', 'lvlMax', 'quickMove', 'chargeMove', 'chargeMove2', 'scanDate', 'catchDate',
  'weight', 'height', 'lucky', 'shadowPurified', 'favorite', 'shiny', 'dust', 'candy', 'xlCandy', 'type1', 'type2', 'ivManual', 'ivMeasured'];
const flat = p => { const o = {}; FIELDS.forEach(k => { const v = p[k]; o[k] = (k === 'lucky' || k === 'favorite' || k === 'shiny' || k === 'ivManual') ? !!v : k === 'shadowPurified' ? String(v == null ? '0' : v) : k === 'ivMeasured' ? !!v : E(v); });
  ['great', 'ultra', 'little'].forEach(l => ['rankPct', 'rankNum', 'statProd', 'dustCost', 'candyCost', 'evolvesTo'].forEach(f => { o[l + '.' + f] = E(p[l] && p[l][f]); })); return o; };

// ---- R1/R2/R4: export -> import -> export ----
const a = app({ roster: roster.map(p => ({ ...p })) });
const csv1 = exportText(a);
const header = csv1.replace(/^\uFEFF/, '').split('\r\n')[0].split(',');
t.eq('R1 the export has 48 columns (the shape the old importer mistook for Poke Genie)', header.length, 48);
const b = app();
importText(b, csv1, 'scout-roster.csv');
t.eq('R1 detected as the app\'s own export, read by name', b._csvMode, 'Scout export, columns matched by name');
t.eq('R2 every row is back', b.state.roster.length, roster.length);
roster.forEach((src, i) => {
  const got = b.state.roster[i];
  const want = flat(src), have = flat(got || {});
  // an "estimated from CP/HP" row has no measured flag; a row with no IVs has none either
  if (!Number.isFinite(src.atkIV)) { want.ivMeasured = false; want.ivManual = false; }
  Object.keys(want).forEach(k => t.eq('R2 ' + src.name + ' ' + k, have[k], want[k]));
});
t.ok('R2 favourites survive (Skarmory, Machamp)', b.state.roster.filter(p => p.favorite).length === 2);
t.ok('R2 shiny survive (Stunfisk, Machamp)', b.state.roster.filter(p => p.shiny).length === 2);
t.eq('R2 shadow and purified survive', b.state.roster.map(p => p.shadowPurified), ['0', '0', '0', '1', '2', '0', '0']);
t.ok('R4 the notice says it is the app\'s own export', /own Scout export/.test(b.state.csvNotice), b.state.csvNotice);
const csv2 = exportText(b);
t.ok('R2 a second export of the re-imported roster is byte-identical to the first', csv2 === csv1, 'the exports differ');

// replacing an existing roster: the confirm sheet says so too
const r = app({ roster: [mon({ idx: 'old1' })] });
r.importCsvText(csv1, 'scout-roster.csv');
t.ok('R4 the replace sheet names the own export', !!r.confirm && /own Scout export/.test(r.confirm.message), r.confirm && r.confirm.message);

// ---- R3: Poke Genie stays positional ----
['qa_roster.csv', 'smoke.csv'].forEach(f => {
  const text = fs.readFileSync(path.join(ROOT, 'scripts', 'fixtures', f), 'utf8');
  const g = app();
  const rows = g.parseCSV(text);
  t.eq('R3 ' + f + ' is read as Poke Genie', g._csvMode, 'Poke Genie layout');
  t.ok('R3 ' + f + ' keeps the positional columns', rows.length > 5 && rows[0].name === 'Dragonite' && rows[0].dex === 149 && rows[0].quickMove === 'Dragon Breath' && (f === 'smoke.csv' || rows[0].catchDate === '2024-01-15'), JSON.stringify(rows[0]));
  t.ok('R3 ' + f + ' notice does not claim an own export', (importText(g, text, f), !/own Scout export/.test(g.state.csvNotice)));
});
(function genieFlags() {
  const row = new Array(47).fill('');
  Object.assign(row, { 0: '1', 1: 'Gyarados', 3: '130', 4: 'M', 5: '2000', 6: '150', 7: '15', 8: '14', 9: '13', 10: '93.3', 11: '30', 12: '30', 13: 'Waterfall', 14: 'Crunch', 15: 'Hydro Pump', 16: '2026-01-01', 18: '2025-05-05', 21: '1', 22: '0', 23: '1', 24: '2500' });
  const hdr = Array.from({ length: 47 }, (_, i) => 'c' + i); hdr[3] = 'Pokemon Number';
  const g = app(); const p = g.parseCSV(hdr.join(',') + '\n' + row.join(','))[0];
  t.eq('R3 a Genie row: moves, dates, lucky and favourite read by position', [p.quickMove, p.chargeMove, p.catchDate, p.lucky, p.favorite, p.dust], ['Waterfall', 'Crunch', '2025-05-05', true, true, 2500]);
})();

// ---- R5: the owner's real export (never committed) ----
const OWNER = process.env.OWNER_CSV || '/root/.claude/uploads/4c7b6159-73e5-5985-b630-09057ac4efc2/5a7410a5-scout-roster-2026-12-13.csv';
if (fs.existsSync(OWNER)) {
  const text = fs.readFileSync(OWNER, 'utf8');
  const o = app();
  importText(o, text, 'scout-roster-2026-12-13.csv');
  t.eq('R5 owner file: 1,495 rows', o.state.roster.length, 1495);
  t.eq('R5 owner file: 202 favourites', o.state.roster.filter(p => p.favorite).length, 202);
  t.eq('R5 owner file: 47 shiny', o.state.roster.filter(p => p.shiny).length, 47);
  t.ok('R5 owner file: quick moves are move names, not levels', o.state.roster.every(p => p.quickMove == null || !/^\d/.test(p.quickMove)));
  t.ok('R5 owner file: level min is read', o.state.roster.filter(p => p.lvlMin != null).length > 1000);
  const again = exportText(o);
  const o2 = app(); importText(o2, again, 'again.csv');
  t.ok('R5 owner file: re-export then re-import changes nothing', JSON.stringify(o2.state.roster.map(flat)) === JSON.stringify(o.state.roster.map(flat)));
} else {
  console.log('R5 skipped: owner CSV not found at ' + OWNER + ' (set OWNER_CSV=<path> to run it)');
}
t.exit();
