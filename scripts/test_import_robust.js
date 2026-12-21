#!/usr/bin/env node
/**
 * test_import_robust.js - round 8 import hardening.
 *   B1 a damaged held-import list (bad entries, reasons missing or not a list) cannot break the review rows, and bad entries are dropped on load
 *   C1 a semicolon or tab separated CSV reads the same rows as the comma one   C2 decimal commas in a semicolon file are numbers, not truncated
 *   C3 a header with no separator at all gives a clear message   C4 a cell that starts with = + - @ is still never kept as a formula
 * USAGE: node scripts/test_import_robust.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const App = makeClass(SRC, ['splitCsvLine', 'CSV_HEADER_FIELDS', 'parseCSV', 'validateImportRows', 'heldClean', 'importHoldRows', 'caughtHowKey']);
const a = new App();

// B1
{
  const good = { id: 'g1', item: { name: 'Pikachu', cp: 500, hp: 60, atkIV: 1, defIV: 2, staIV: 3 }, reasons: ['CP looks wrong'] };
  a.state = { importHold: [null, 5, 'x', {}, { id: 'a' }, { id: 'b', item: 'str' }, { id: 'c', item: { name: 'Eevee' } }, { id: 'd', item: { name: 'Mew' }, reasons: 'oops' }, { id: 'e', item: { name: 'Mew' }, reasons: [1, null, 'ok'] }, good] };
  let rows, err = null;
  try { rows = a.importHoldRows(); } catch (e) { err = e; }
  t.ok('B1 importHoldRows does not throw on damaged entries', !err, err && String(err));
  t.eq('B1 only entries with an id and an item are shown', rows && rows.map(r => r.key), ['c', 'd', 'e', 'g1']);
  t.ok('B1 every row has readable reason text', rows && rows.every(r => typeof r.reasons === 'string' && r.reasons.endsWith('.') && !/undefined|null/.test(r.reasons)), rows && rows.map(r => r.reasons));
  t.eq('B1 a good entry reads as before', rows && rows[3].reasons, 'CP looks wrong.');
  t.eq('B1 heldClean on a non-list is empty', [a.heldClean(null), a.heldClean({})], [[], []]);
}

// C
const csv = fs.readFileSync(path.join(__dirname, 'fixtures', 'smoke.csv'), 'utf8');
function recode(text, sep) { // comma csv -> another separator, quoting any cell that holds it, a quote or a line break
  return text.split(/\r?\n/).filter(Boolean).map(l => { const cells = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { cells.push(cur); cur = ''; } else cur += c; } cells.push(cur); return cells.map(x => /["\n;\t]/.test(x) || x.includes(sep) ? '"' + x.replace(/"/g, '""') + '"' : x).join(sep); }).join('\n');
}
const base = a.parseCSV(csv);
t.ok('C0 the comma fixture parses', Array.isArray(base) && base.length > 0, base && base.length);
for (const [label, sep] of [['semicolon', ';'], ['tab', '\t']]) {
  let rows = null, err = null;
  try { rows = a.parseCSV(recode(csv, sep)); } catch (e) { err = e; }
  t.ok('C1 ' + label + ' file parses', !err && Array.isArray(rows), err && String(err));
  t.eq('C1 ' + label + ' file reads the same rows as the comma file', rows && rows.map(r => [r.name, r.cp, r.hp, r.atkIV, r.defIV, r.staIV, r.dex]), base.map(r => [r.name, r.cp, r.hp, r.atkIV, r.defIV, r.staIV, r.dex]));
}
{
  const h = 'Name;CP;HP;Atk IV;Def IV;Sta IV;IV Avg\nPikachu;500;60;10;11;12;73,3\n';
  const rows = a.parseCSV(h);
  t.eq('C2 a decimal comma in a semicolon file is 73.3, not 73', rows && rows[0] && rows[0].ivAvg, 73.3);
  t.eq('C2 the other cells are read', rows && rows[0] && [rows[0].name, rows[0].cp, rows[0].atkIV], ['Pikachu', 500, 10]);
}
{
  let msg = null;
  try { a.parseCSV('Name\nPikachu\nEevee\n'); } catch (e) { msg = String(e.message); }
  t.ok('C3 a header with no separator is refused with a clear message', msg && /separates the columns/.test(msg), msg);
  t.eq('C3 an empty file is still just empty', a.parseCSV(''), []);
}
{
  const cells = a.splitCsvLine("'=1+1;'+SUM(A1);'@x;ok", ';');
  t.eq('C4 the export guard apostrophe is still stripped (semicolon file)', cells, ['=1+1', '+SUM(A1)', '@x', 'ok']);
  t.eq('C4 comma default unchanged', a.splitCsvLine('a,"b,c",d'), ['a', 'b,c', 'd']);
}
t.exit();
