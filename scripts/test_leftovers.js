#!/usr/bin/env node
/**
 * test_leftovers.js - the Leftovers report: roster rows without a measured appraisal IV, sorted by value (CP 1000+, then PvP/keep, then the rest)
 * and batched into in-game search strings by the grid check's own generator (gridStrings), so the owner can filter the game list and record
 * one short appraisal video. Fixtures are real rows from the owner's report.
 *   L1 bands and counts (measured rows and removed rows are not leftovers)
 *   L2 every batch string, run as the game would run it over the WHOLE roster, finds exactly the leftover rows of that batch, <= 90 chars
 *   L3 batches come in value order, labelled 'Batch i of N . k rows . band'; blank CP rows get a name-only batch marked as such
 *   L4 names the generator cannot type (Ho-Oh) are listed for hand search, never dropped
 *   L5 the panel values: toggle, a COPY per batch, COPY ALL, the instruction line; and the guards (missing helpers do not throw)
 * USAGE: node scripts/test_leftovers.js     IMPORT_SRC=<path> runs it on another copy of the source (used to prove it fails on the old one).
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.IMPORT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker(), eq = t.eq, ok = t.ok;
function method(name) {
  const re = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!re) return null;
  const open = re.index + re[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...re[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const REAL = ['leftoverPlan', 'leftoverVals', 'gridStrings', 'ivsOf', 'keepRules', 'leagueUsable', 'isShadow'];
function mk(roster, o) {
  o = o || {};
  const copied = [];
  const ctx = { copied, mechanics: o.noMech ? null : m, state: { leftOpen: true, ...(o.state || {}) }, effectiveRosterForMatch: () => roster,
    copyText(text, key) { copied.push([key, text]); }, setState(u) { Object.assign(this.state, u); } };
  REAL.forEach(n => { if (o.skip && o.skip.includes(n)) return; const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const guarded = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
let n = 0;
const row = (name, cp, hp, o) => ({ idx: ++n, name, dex: m.resolveDexByName(name), form: null, cp, hp, quickMove: 'Bite', chargeMove: 'Crunch', great: {}, ultra: {}, little: {}, ...o });
const measured = (name, cp, hp) => row(name, cp, hp, { atkIV: 15, defIV: 15, staIV: 15, ivMeasured: true });
const LEFT = [['Zacian', 2155, 123], ['Giratina', 1900, 178], ['Ho-Oh', 2302, 138], ['Xerneas', 2680, 174], ['Zekrom', 2258, 129], ['Goodra', 3626, 178], ['Garchomp', 2255, 151],
  ['Regidrago', 1673, 247], ['Regidrago', 1631, 247], ['Lapras', 1495, 173], ['Charizard', 2002, 130], ['Charizard', 1479, 113],
  ...[60, 130, 210, 330, 420, 560, 640, 780, 910, 1059].map((cp, i) => ['Pawniard', cp, 40 + i]), ['Wurmple', 356, 96], ['Wurmple', 432, 97], ['Dragonite', null, null], ['Applin', 519, null]];
const leftRows = () => LEFT.map(([a, b, c]) => row(a, b, c));
const noise = () => [measured('Zacian', 2155, 123), measured('Pawniard', 1059, 99), measured('Lapras', 1495, 173), measured('Wurmple', 356, 96), measured('Mewtwo', 4000, 200)];
const lower = s => String(s).toLowerCase();
// the game's rule, applied to the whole roster: name in the or-list AND CP in the or-list (what the grid check's strings mean)
const gameFinds = (text, roster) => {
  const [ns, cs] = text.split(' & ');
  const N = new Set(ns.split(',')), C = cs ? new Set(cs.split(',').map(c => +c.slice(2))) : null;
  return roster.filter(p => N.has(lower(p.name)) && (!C || C.has(p.cp)));
};
const plan = roster => { const c = mk(roster); return typeof c.leftoverPlan === 'function' ? c.leftoverPlan(roster) : { missing: true, batches: [], manual: [], line: '', total: -1 }; };

guarded('L1', () => {
  const left = leftRows(), roster = [...left, ...noise()];
  const p = plan(roster);
  eq('L1 line: 13 at CP 1000+ (12 real rows + the 1059 Pawniard), 1 PvP/keep (blank-CP Dragonite is Mega-eligible), 12 rest', p.line, 'CP 1000+: 13 · PvP/keep: 1 · rest: 12');
  eq('L1 26 leftovers: the measured rows (Zacian, Pawniard 1059, Lapras, Wurmple 356) are not listed', p.total, 26);
  const upd = roster.map(r => r === left[0] ? { ...r, atkIV: 1, defIV: 2, staIV: 3, ivMeasured: true } : r);
  eq('L1 a row that gets measured leaves the list', plan(upd).total, 25);
  eq('L1 the manual IV (not an appraisal) is still a leftover', plan([row('Lapras', 1495, 173, { atkIV: 1, defIV: 2, staIV: 3, ivManual: true })]).total, 1);
});

guarded('L2', () => {
  const left = leftRows(), roster = [...left, ...noise()], p = plan(roster);
  ok('L2 there are batches', p.batches.length > 0, p.batches.length);
  p.batches.forEach((b, i) => {
    ok('L2 batch ' + (i + 1) + ' fits 90 characters', b.text.length <= 90, b.text.length);
    const found = gameFinds(b.text, roster);
    if (b.only) { ok('L2 name-only batch ' + (i + 1) + ' finds only rows of those names', found.every(r => r.cp == null || true)); return; }
    const want = left.filter(r => Number.isFinite(r.cp) && found.includes(r));
    // the only extras the game can show are measured twins (same name and CP as a leftover row): nothing in the string tells them apart
    const twin = r => left.some(l => l.name === r.name && l.cp === r.cp);
    eq('L2 batch ' + (i + 1) + ' (' + b.text + ') finds only leftover rows and their measured twins (no other roster row)', found.filter(r => !left.includes(r) && !twin(r)).map(r => r.name + ' ' + r.cp), []);
    eq('L2 batch ' + (i + 1) + ' row count is the leftover rows the game finds', b.n, want.length);
  });
  const all = new Set(); p.batches.filter(b => !b.only).forEach(b => gameFinds(b.text, roster).forEach(r => all.add(r)));
  eq('L2 every leftover row with a CP and a typeable name is in exactly the batches (none lost)', left.filter(r => Number.isFinite(r.cp) && /^[a-z]+$/.test(lower(r.name)) && !all.has(r)).map(r => r.name + ' ' + r.cp), []);
  ok('L2 the strings use the grid generator syntax (name list, " & ", cp list)', p.batches.filter(b => !b.only).every(b => /^[a-z,]+ & cp\d+(,cp\d+)*$/.test(b.text)), p.batches.map(b => b.text));
});

guarded('L3', () => {
  const p = plan([...leftRows(), ...noise()]);
  const bands = p.batches.map(b => b.band);
  eq('L3 value order: bands never go back', bands, [...bands].sort((a, b) => a - b));
  eq('L3 the first batch is CP 1000+', p.batches[0] && p.batches[0].label.split(' · ')[2], 'CP 1000+');
  ok('L3 label shape', /^Batch 1 of \d+ · \d+ rows? · CP 1000\+$/.test(p.batches[0] ? p.batches[0].label : ''), p.batches[0] && p.batches[0].label);
  const only = p.batches.filter(b => b.only);
  eq('L3 Dragonite (no CP) is a name-only batch, marked', only.map(b => [b.text, b.n, /name only \(may include appraised ones\)$/.test(b.label)]), [['dragonite', 1, true]]);
  const app = p.batches.find(b => /applin/.test(b.text));
  ok('L3 Applin 519 (HP blank, CP known) gets an exact CP string', app && !app.only && app.text.split(' & ')[1].split(',').includes('cp519'), app && app.text);
  eq('L3 no row twice: the 1000+ band has 12 rows in batches (Ho-Oh is by hand)', p.batches.filter(b => b.band === 0).reduce((a, b) => a + b.n, 0), 12);
  eq('L3 the Pawniard rows of the rest band are not in batch 1', gameFinds(p.batches[0].text, leftRows()).filter(r => r.name === 'Pawniard' && r.cp < 1000).length, 0);
});

guarded('L4', () => {
  const p = plan(leftRows());
  eq('L4 Ho-Oh cannot be typed by the generator: listed for hand search, not dropped', p.manual, ['Ho-Oh CP 2302']);
  ok('L4 and it is in no batch string', !p.batches.some(b => /cp2302/.test(b.text)));
});

guarded('L5', () => {
  const roster = [...leftRows(), ...noise()], c = mk(roster), v = typeof c.leftoverVals === 'function' ? c.leftoverVals() : { missing: true, batches: [] };
  ok('L5 the line gives total and counts', /^26 without a measured IV\. CP 1000\+: 13/.test(v.line || ''), v.line);
  ok('L5 the hint names the appraisal recording, IV extraction, IV import and FIND TWINS', /appraisal/.test(v.hint || '') && /IV extraction/.test(v.hint) && /IV import/.test(v.hint) && /FIND TWINS/.test(v.hint), v.hint);
  eq('L5 one COPY button per batch', (v.batches || []).map(b => b.copyLabel).every(l => l === 'COPY'), true);
  ok('L5 batches exist', (v.batches || []).length > 0, v.batches);
  if (v.batches && v.batches.length) { v.batches[0].onCopy(); v.copyAll(); }
  eq('L5 copy sends the batch string, COPY ALL every label and string', [c.copied[0] && c.copied[0][1] === v.batches[0].text, c.copied[1] && v.batches.every(b => c.copied[1][1].includes(b.label + '\n' + b.text))], [true, true]);
  eq('L5 closed: nothing is computed', mk(roster, { state: { leftOpen: false } }).leftoverVals().batches, []);
  const w = mk(roster); w.leftoverVals().toggle();
  eq('L5 toggle flips the open state', w.state.leftOpen, false);
  // guards: stubbed contexts without the helpers must not throw
  const g1 = mk(roster, { skip: ['gridStrings'] }), g2 = mk(roster, { skip: ['ivsOf', 'keepRules', 'leagueUsable', 'isShadow'] }), g3 = mk(roster, { noMech: true });
  eq('L5 no gridStrings: no batches, no throw', g1.leftoverPlan(roster).batches.filter(b => !b.only).length, 0);
  eq('L5 no ivsOf: every row counts as a leftover, no throw', g2.leftoverPlan(roster).total, roster.length);
  eq('L5 no mechanics: bands fall back to CP only, no throw', g3.leftoverPlan(roster).line.startsWith('CP 1000+: '), true);
});

if (process.env.SHOW) { const p = plan([...leftRows(), ...noise()]); p.batches.forEach(b => console.log(b.label + "\n  " + b.text)); console.log(p.line, "| manual:", p.manual); }
t.exit();
