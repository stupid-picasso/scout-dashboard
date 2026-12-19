#!/usr/bin/env node
/**
 * test_csv_roundtrip_fields.js - every persisted per-Pokemon field survives the app's CSV export -> import.
 *   F1 each extra field (costume, background, size class, shiny state, Max levels, evolve candy, name reviewed, IV range, ...) round-trips
 *   F2 the extra columns come AFTER the 48 existing ones, so the first 48 headers are unchanged; a roster without them exports 48 columns
 *   F3 an old export (no extra columns) still imports, and the new fields are simply absent
 *   F4 a quoted newline inside a cell stays in its cell (export and a hand-written file); a file that ends inside a quote falls back to lines
 *   F5 a second export of the re-imported roster is byte-identical
 * USAGE: node scripts/test_csv_roundtrip_fields.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();

function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function app(state) {
  const c = { state: { roster: [], removedIds: [], ivOverrides: {}, completedIds: [], transferQueue: [], addedPokemon: [], ...(state || {}) }, saved: null };
  ['splitCsvLine', 'CSV_HEADER_FIELDS', 'parseCSV', 'validateImportRows', 'importCsvText', 'applyCsvImport', 'sanitizeRoster', 'exportCsv', 'csvExtraFields'].forEach(n => { const f = method(n); if (f) c[n] = f.bind(c); });
  c.setState = function (p) { Object.assign(this.state, typeof p === 'function' ? p(this.state) : p); };
  c.askConfirm = function (o) { this.confirm = o; };
  c.closeConfirm = function () {};
  c.effectiveRosterForMatch = function () { return this.state.roster; };
  c.candyStockFor = function (p) { return { candy: p.candy != null ? p.candy : null, xlCandy: p.xlCandy != null ? p.xlCandy : null }; };
  c.saveTextFile = function (name, text) { this.saved = { name, text }; return Promise.resolve(); };
  return c;
}
const importText = (c, text) => { c.importCsvText(text, 'x.csv'); if (c.confirm) { c.confirm.actions[0].run(); c.confirm = null; } };
const exportText = c => { c.exportCsv(); return c.saved.text; };
const lg = () => ({ rankPct: null, rankNum: null, statProd: null, dustCost: null, candyCost: null, evolvesTo: null });
const mon = o => ({ idx: 0, name: 'Pidgey', form: '', dex: 16, gender: 'M', cp: 300, hp: 50, atkIV: 5, defIV: 6, staIV: 7, ivAvg: 40, lvlMin: 12, lvlMax: 12,
  quickMove: 'Tackle', chargeMove: 'Air Cutter', chargeMove2: null, scanDate: '2026-12-07', catchDate: '2026-01-02', weight: '1.5kg', height: '0.3m',
  lucky: false, shadowPurified: '0', favorite: false, shiny: false, dust: 1000, candy: 25, xlCandy: null, type1: 'Normal', type2: 'Flying',
  great: lg(), ultra: lg(), little: lg(), ...o });
const roster = [
  mon({ name: 'Pikachu', dex: 25, costume: true, background: true, backgroundKind: 'location', sizeClass: 'XXL', shiny: true, shinyState: 'suspected', evolveCandy: 50, nameReviewed: true }),
  mon({ name: 'Charizard', dex: 6, dynamax: true, gigantamax: true, maxAttackLevel: 3, maxGuardLevel: 2, maxSpiritLevel: 1, maxMoveName: 'G-Max Wildfire', canEvolve: false, noEvolve: true }),
  mon({ name: 'Wooloo', dex: 831, atkIV: null, defIV: null, staIV: null, ivAvg: null, ivRange: { atk: [0, 2], def: [10, 15], sta: [13, 13] }, ivCandidates: 7, ivSolved: false, dynamax: false, canEvolve: true, noEvolve: false }),
  mon({ name: 'Eevee', dex: 133, costumeSuspected: true, backgroundSuspected: true, formReviewed: true, typeReviewed: true, forTrade: true, evoPick: 'Umbreon', shadowPurifiedOwner: true, shadowPurified: '1' }),
  mon({ name: 'Rattata', dex: 19, quickMove: 'Tackle\nsecond line', weight: '0.4kg' })
].map((p, i) => ({ ...p, idx: 'r' + i }));
const EXTRA = ['costume', 'background', 'backgroundKind', 'costumeSuspected', 'backgroundSuspected', 'sizeClass', 'shinyState', 'dynamax', 'gigantamax', 'maxAttackLevel', 'maxGuardLevel',
  'maxSpiritLevel', 'maxMoveName', 'evolveCandy', 'canEvolve', 'noEvolve', 'evoPick', 'nameReviewed', 'formReviewed', 'typeReviewed', 'forTrade', 'shadowPurifiedOwner', 'ivRange', 'ivSolved', 'ivCandidates'];

const a = app({ roster: roster.map(p => ({ ...p })) });
const csv1 = exportText(a);
const header = csv1.replace(/^\uFEFF/, '').split('\r\n')[0].split(',');
t.ok('F2 the extra columns are appended (more than 48 headers)', header.length > 48, header.length);
t.eq('F2 the first headers stay in the old order', header.slice(0, 4), ['Index', 'Name', 'Form', 'Pokemon Number']);
t.eq('F2 the 48th header is still Evolves To (L)', header[47], 'Evolves To (L)');
const b = app();
importText(b, csv1);
t.eq('F1 every row is back', b.state.roster.length, roster.length);
roster.forEach((src, i) => {
  const got = b.state.roster[i] || {};
  EXTRA.forEach(k => { if (src[k] !== undefined) t.eq('F1 ' + src.name + ' ' + k, got[k], src[k]); else t.ok('F1 ' + src.name + ' ' + k + ' stays absent', got[k] === undefined, got[k]); });
});
t.eq('F4 a newline inside a quoted cell survives the round trip', b.state.roster[4].quickMove, 'Tackle\nsecond line');
t.eq('F4 and the cell after it is still in the right column', b.state.roster[4].weight, '0.4kg');
t.ok('F5 a second export is byte-identical', exportText(b) === csv1);

// F2/F3: an export of a roster that uses none of the extra fields has the old 48 columns and imports as before.
const plain = app({ roster: [mon({ idx: 'p0' }), mon({ idx: 'p1', name: 'Zubat', dex: 41 })] });
const csvOld = exportText(plain);
t.eq('F2 a roster without extra fields exports 48 columns', csvOld.replace(/^\uFEFF/, '').split('\r\n')[0].split(',').length, 48);
const o = app(); importText(o, csvOld);
t.eq('F3 an old-format export imports', o.state.roster.map(p => p.name), ['Pidgey', 'Zubat']);
t.ok('F3 and carries none of the new fields', o.state.roster.every(p => EXTRA.every(k => p[k] === undefined)));
// a file with exactly the old 48 columns (the extra columns are optional)
const hdr48 = header.slice(0, 48).join(',');
const oneRow = hdr48 + '\r\n' + '1,Gyarados,,130,M,2000,150,15,14,13,93.3,appraisal,30,30,Waterfall,Crunch,Hydro Pump,2026-01-01,2025-05-05,6.5kg,6.5m,,0,,,2500,10,5,Water,Flying,,,,,,,,,,,,,,,,,,\r\n';
const g = app(); importText(g, oneRow);
t.ok('F3 a row with exactly the old columns imports', g.state.roster.length === 1 && g.state.roster[0].name === 'Gyarados' && g.state.roster[0].atkIV === 15, JSON.stringify(g.state.roster[0]));

// F4: a hand-written file with a quoted newline in the middle of a row.
const hand = hdr48 + '\r\n' + '1,"Gyarados, the ""red""",,130,M,2000,150,15,14,13,93.3,appraisal,30,30,"Water\nfall",Crunch,Hydro Pump,2026-01-01,2025-05-05,6.5kg,6.5m,,0,,,2500,10,5,Water,Flying,,,,,,,,,,,,,,,,,,\r\n'
  + '2,Zubat,,41,M,300,50,1,2,3,13.3,appraisal,10,10,Bite,Poison Fang,,2026-01-01,2025-05-05,1kg,1m,,0,,,1000,1,1,Poison,Flying,,,,,,,,,,,,,,,,,,\r\n';
const h = app(); const rows = h.parseCSV(hand);
t.eq('F4 two rows, not three or four', rows.map(r => r.name), ['Gyarados, the "red"', 'Zubat']);
t.eq('F4 the quoted newline is kept inside its cell', rows[0].quickMove, 'Water\nfall');
t.eq('F4 the next row is read in full', [rows[1].cp, rows[1].quickMove], [300, 'Bite']);
// an unterminated quote must not swallow the rest of the file
const broken = hdr48 + '\r\n' + '1,"Gyarados,,130,M,2000,150,15,14,13,93.3,appraisal,30,30,Waterfall,Crunch,,2026-01-01,2025-05-05,6.5kg,6.5m,,0,,,2500,10,5,Water,Flying,,,,,,,,,,,,,,,,,,\r\n'
  + '2,Zubat,,41,M,300,50,1,2,3,13.3,appraisal,10,10,Bite,Poison Fang,,2026-01-01,2025-05-05,1kg,1m,,0,,,1000,1,1,Poison,Flying,,,,,,,,,,,,,,,,,,\r\n';
const bk = app().parseCSV(broken);
t.ok('F4 a file that ends inside a quote still yields the later rows', bk.length === 2 && bk[1].name === 'Zubat', bk.map(r => r.name));
t.exit();
