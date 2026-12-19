#!/usr/bin/env node
/**
 * test_import_no_overwrite.js - a video/appraisal import never silently overwrites what the owner already has.
 *   N1 a row the owner typed IVs for (ivManual) keeps them when a video read differs; the read is listed in review as "kept"
 *   N2 two reads of one row (same name/CP/HP) with different spreads: the first is applied, the second is left in review
 *   N3 an owner-confirmed read, and a read that agrees with the row, still apply
 *   N4 re-importing the app's own CSV export does not duplicate Pokemon that were added by video (roster 1 + added 1 -> 2 rows)
 * USAGE: node scripts/test_import_no_overwrite.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanicsContext, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();
// The method named `name` from the source, with whatever parameter list it has (so the same test runs on the old source).
function method(name) {
  const mm = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!mm) return null;
  const open = mm.index + mm[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mm[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const METHODS = ['appraisalHintFromItem', 'baseStatCandidates', 'spreadFitsStars', 'appraisalIvUnsure', 'measuredSpreadOrder', 'unsureSpreadChoices', 'applyMeasuredIv',
  'mergeAppraisalImport', 'commitBaked', 'pushNow', 'reviewRow', 'solveAndApplyAppraisal', 'approxAppraisalMatch', 'ivOnlyCandidate', 'cpLessMatch', 'ivDuplicatesRow',
  'cpFoldSound', 'ivsOf', 'readFlagOf', 'cpNearRow', 'clippedOfRow', 'noCpPass', 'candFitPick'];
function mk(roster) {
  const ctx = { mechanics: m, state: { ivOverrides: {}, roster: [], addedPokemon: [] }, effectiveRosterForMatch: () => roster,
    isShadow: () => false, littleCupEligible: () => false, knownSpread: () => null,
    bakeOverridesIntoRecords: o => ({ overrides: o, roster: [], addedPokemon: [] }),
    setState: function (u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); }, pushCloud: () => {}, recordDistinguisher: () => '' };
  METHODS.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.stack || e.message); } };
const DEX = 387, CP = 1066, HP = 122;   // Turtwig: many spreads fit this CP/HP
const A = [15, 7, 15], B = [10, 15, 14], TYPED = [10, 14, 14];
const row = (idx, o) => ({ idx, name: 'Turtwig', dex: DEX, cp: CP, hp: HP, ...o });
const read = (s, o) => ({ name: 'Turtwig', dex: DEX, cp: CP, hp: HP, atkIV: s[0], defIV: s[1], staIV: s[2], ivSource: 'bar-measure', barDrift: 0, barConfidence: 'high', maxed: [],
  ivCandidateSets: [[s[0]], [s[1]], [s[2]]], ...o });
const ivs = o => o && [o.atkIV, o.defIV, o.staIV];
guarded('N0', () => t.ok('N0 both fixture spreads fit', [A, B].every(s => (m.solveIVs(m.BASE_STATS[DEX], CP, HP) || []).some(c => c.atkIV === s[0] && c.defIV === s[1] && c.staIV === s[2]))));
guarded('N1', () => {
  const c = mk([row(1, { atkIV: TYPED[0], defIV: TYPED[1], staIV: TYPED[2], ivManual: true, ivMeasured: true })]);
  const sum = c.mergeAppraisalImport([read(B)]);
  t.eq('N1 typed IVs untouched', c.state.ivOverrides[1], undefined);
  t.eq('N1 counts', [sum.applied, sum.kept], [0, 1]);
  const r = sum._review[0];
  t.eq('N1 review row is kept and says both spreads', [r._status, /kept your typed IVs 10\/14\/14/.test(r.iv), /video read 10\/15\/14/.test(r.iv)], ['kept', true, true]);
  // typed IVs also held as an override (the roster row is baked later)
  const c2 = mk([row(1)]);
  c2.state.ivOverrides = { 1: { atkIV: TYPED[0], defIV: TYPED[1], staIV: TYPED[2], ivManual: true, ivMeasured: true } };
  const s2 = c2.mergeAppraisalImport([read(B)]);
  t.eq('N1 typed IVs held as an override are kept too', [ivs(c2.state.ivOverrides[1]), s2.kept], [TYPED, 1]);
  // earlier measured (not typed) spread that differs
  const c3 = mk([row(1, { ...{ atkIV: A[0], defIV: A[1], staIV: A[2] }, ivMeasured: true })]);
  const s3 = c3.mergeAppraisalImport([read(B)]);
  t.eq('N1 an earlier measured spread is kept too', [c3.state.ivOverrides[1], s3.kept], [undefined, 1]);
});
guarded('N2', () => {
  const c = mk([row(1)]);
  const sum = c.mergeAppraisalImport([read(A), read(B)]);
  t.eq('N2 first read wins', ivs(c.state.ivOverrides[1]), A);
  t.eq('N2 counts', [sum.applied, sum.kept], [1, 1]);
  t.eq('N2 second read listed as kept', sum._review.map(r => r._status), ['applied', 'kept']);
  const c2 = mk([row(1)]);
  const s2 = c2.mergeAppraisalImport([read(A), read(A)]);
  t.eq('N2 two agreeing reads are not a conflict', [ivs(c2.state.ivOverrides[1]), s2.kept], [A, undefined]);
});
guarded('N3', () => {
  const c = mk([row(1, { atkIV: TYPED[0], defIV: TYPED[1], staIV: TYPED[2], ivManual: true, ivMeasured: true })]);
  const sum = c.mergeAppraisalImport([read(B, { ivSource: 'owner-confirmed' })]);
  t.eq('N3 an owner-confirmed read replaces', [ivs(c.state.ivOverrides[1]), sum.applied, sum.kept], [B, 1, undefined]);
  const c2 = mk([row(1, { atkIV: B[0], defIV: B[1], staIV: B[2], ivMeasured: true })]);
  const s2 = c2.mergeAppraisalImport([read(B)]);
  t.eq('N3 a read that agrees still applies', [ivs(c2.state.ivOverrides[1]), s2.kept], [B, undefined]);
});

// N4: the app's own CSV export, re-imported, replaces the added Pokemon too (they are rows of the export).
guarded('N4', () => {
  const c = { state: { roster: [], removedIds: [], ivOverrides: {}, completedIds: [], transferQueue: [], addedPokemon: [] }, saved: null };
  ['splitCsvLine', 'CSV_HEADER_FIELDS', 'parseCSV', 'validateImportRows', 'importCsvText', 'applyCsvImport', 'sanitizeRoster', 'exportCsv', 'undoImport'].forEach(n => { c[n] = method(n).bind(c); });
  c.setState = function (p) { Object.assign(this.state, typeof p === 'function' ? p(this.state) : p); };
  c.askConfirm = function (o) { this.confirm = o; };
  c.closeConfirm = function () {};
  c.effectiveRosterForMatch = function () { return this.state.roster.concat(this.state.addedPokemon); };
  c.candyStockFor = p => ({ candy: p.candy != null ? p.candy : null, xlCandy: null });
  c.saveTextFile = function (name, text) { this.saved = text; return Promise.resolve(); };
  const mon = (idx, name, cp, hp, extra) => ({ idx, name, form: '', dex: 16, gender: 'M', cp, hp, atkIV: 10, defIV: 11, staIV: 12, ivAvg: 73.3, ivMeasured: true, lvlMin: 12, lvlMax: 12, dust: 1000,
    great: {}, ultra: {}, little: {}, ...extra });
  c.state.roster = [mon('r1', 'Pidgey', 300, 50)];
  c.state.addedPokemon = [mon('a1', 'Rattata', 200, 40, { dex: 19 })];
  c.exportCsv();
  const csv = c.saved;
  c.importCsvText(csv, 'scout-roster.csv');
  if (c.confirm) { c.confirm.actions[0].run(); c.confirm = null; }
  const eff = c.effectiveRosterForMatch();
  t.eq('N4 two rows after the round trip', eff.map(p => p.name).sort(), ['Pidgey', 'Rattata']);
  t.eq('N4 added list emptied (its rows now live in the roster)', c.state.addedPokemon.length, 0);
  c.undoImport();
  t.eq('N4 undo brings the roster and the added Pokemon back', [c.state.roster.length, c.state.addedPokemon.length], [1, 1]);
});
t.exit();
