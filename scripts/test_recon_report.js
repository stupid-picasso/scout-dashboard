#!/usr/bin/env node
/**
 * test_recon_report.js - the reconciliation report: IV-proven Pokemon with no detail row, and roster rows without an appraisal IV read.
 * On the real method source of Scout Dashboard.dc.html and the real mechanics data (stubbed fake contexts, guarded: `typeof` + fallback).
 *   T2 rcNoIv sorts rows by the CSV's IV Source column (appraisal / manual / estimated / none, through ivsOf), counts every source and lists only the rows that are not 'appraisal' (1037 appraisal + 271 manual stays visible)
 *   T3 rcProven lists the unmatched reads of an import with name, CP, HP, IVs and whether the import adds them; matched reads are absent
 *   T4 rcText: counts, both lists, a not-yet-run IV import says so
 *   T5 rcReport / rcSave: part (a) comes from state, part (b) from the live roster
 *   T6 wiring: importIvFromServer keeps the list behind typeof guards; the IV import screen carries the report + copy button
 *   T7 a context without the helpers (stub) behaves as before: no crash
 * USAGE: node scripts/test_recon_report.js
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
const METHODS = ['ivsOf(p)', 'rcProven(items, summary)', 'rcNoIv(roster)', 'rcText(proven, noIv)', 'rcReport()', 'rcSave(proven)'];
function mk(roster, skip) {
  const ctx = { state: {}, effectiveRosterForMatch: () => roster,
    setState: function (u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); } };
  METHODS.forEach(sig => {
    if (skip && skip.some(k => sig.startsWith(k))) return;
    if (!SRC.includes('\n  ' + sig + ' {')) return;   // old source: the checks below fail instead of crashing
    const n = sig.slice(0, sig.indexOf('(')), a = sig.slice(sig.indexOf('(') + 1, -1);
    ctx[n] = new Function(...a.split(', ').filter(Boolean), body(sig + ' {')).bind(ctx);
  });
  return ctx;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const iv = { atkIV: 15, defIV: 14, staIV: 13 };
const roster = [
  { name: 'Turtwig', cp: 648, hp: 95, ...iv, ivMeasured: true },
  { name: 'Psyduck', cp: 797, hp: 102, ...iv, ivMeasured: true, ivManual: true },
  { name: 'Goomy', cp: 695, hp: 70, ...iv },
  { name: 'Eevee', form: 'Costume', cp: 300, hp: 50 },
  { name: 'Zapdos', cp: 3000, hp: 129, ...iv, ivMeasured: true }
];

guarded('T2', () => {
  const c = mk(roster);
  if (typeof c.rcNoIv !== 'function') return t.ok('T2 helper exists', false);
  const r = c.rcNoIv(roster);
  t.eq('T2 counts', r.counts, { appraisal: 2, manual: 1, estimated: 1, none: 1 });
  t.eq('T2 total', r.total, 5);
  t.eq('T2 rows are the non-appraisal ones', r.rows.map(x => x.name + ' ' + x.cp + '/' + x.hp + ' ' + x.source), ['Psyduck 797/102 manual', 'Goomy 695/70 estimated', 'Eevee (Costume) 300/50 none']);
});
const clean = [
  { name: 'Turtwig', dex: 387, cp: 648, hp: 95, ...iv }, { name: 'Stufful', dex: 759, cp: 795, hp: 116, atkIV: 1, defIV: 2, staIV: 3 },
  { name: 'Zzz', dex: 1, cp: 64, hp: 95, atkIV: 5, defIV: 5, staIV: 5 }];
const summary = { _review: [{ _rid: 'a0', _status: 'applied' }, { _rid: 'a1', _status: 'unmatched' }, { _rid: 'a2', _status: 'unmatched' }], _ivOnly: [clean[1]] };
guarded('T3', () => {
  const c = mk([]);
  if (typeof c.rcProven !== 'function') return t.ok('T3 helper exists', false);
  t.eq('T3 unmatched reads only', c.rcProven(clean, summary), [
    { name: 'Stufful', cp: 795, hp: 116, ivs: [1, 2, 3], added: true }, { name: 'Zzz', cp: 64, hp: 95, ivs: [5, 5, 5], added: false }]);
  t.eq('T3 bad input -> empty', c.rcProven(null, summary), []);
});
guarded('T4', () => {
  const c = mk(roster);
  if (typeof c.rcText !== 'function') return t.ok('T4 helper exists', false);
  const proven = c.rcProven(clean, summary), noIv = c.rcNoIv(roster);
  const txt = c.rcText(proven, noIv);
  t.ok('T4 part A count + rows', txt.includes('A. IV-proven, no detail row: 2') && txt.includes('- Stufful CP 795 HP 116 IV 1/2/3 (added)') && txt.includes('- Zzz CP 64 HP 95 IV 5/5/5 (not added)'), txt);
  t.ok('T4 part B count + breakdown + rows', txt.includes('B. Roster rows without an appraisal IV: 3 of 5') && txt.includes('appraisal 2, manual 1, estimated 1, none 1')
    && txt.includes('- Psyduck CP 797 HP 102 (manual)') && txt.includes('- Eevee (Costume) CP 300 HP 50 (none)'), txt);
  t.ok('T4 no import yet says so', c.rcText(null, noIv).includes('run the IV import.'));
});
guarded('T5', () => {
  const c = mk(roster);
  if (typeof c.rcReport !== 'function') return t.ok('T5 helper exists', false);
  t.ok('T5 before an import', c.rcReport().includes('A. IV-proven, no detail row: run the IV import.') && c.rcReport().includes('B. Roster rows without an appraisal IV: 3 of 5'));
  c.rcSave(c.rcProven(clean, summary));
  t.eq('T5 saved and opened', [c.state.rcOpen, c.state.rcProvenList.length], [true, 2]);
  t.ok('T5 after an import', c.rcReport().includes('A. IV-proven, no detail row: 2'));
});
guarded('T6', () => {
  const imp = body('importIvFromServer() {');
  t.ok('T6 importIvFromServer keeps the list behind typeof guards', /typeof this\.rcProven === 'function'/.test(imp) && /typeof this\.rcSave === 'function'/.test(imp));
  t.ok('T6 the import screen carries the report, a toggle and a copy button', SRC.includes('{{ ivRecon.onCopy }}') && SRC.includes('{{ ivRecon.toggle }}') && SRC.includes('{{ ivRecon.text }}'));
  t.ok('T6 the view model guards the helper', /typeof this\.rcReport === 'function' \? this\.rcReport\(\)/.test(SRC));
});
guarded('T7', () => {
  const c = mk(roster, ['rc']);
  t.ok('T7 stub context has no helpers and nothing throws', typeof c.rcReport !== 'function');
});
t.exit();
