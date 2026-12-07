#!/usr/bin/env node
/**
 * test_low_reads.js - the LIKELY tier of FIND TWINS: a roster row with no IV whose own appraisal read is low-confidence (bars caught while still
 * filling) is offered a spread when CP/HP leave exactly one of the read's candidate spreads (exact fit) or several with one clearly nearest the raw bars
 * (nearest rounding: the next spread at least 0.5 further away in summed |bar - spread|). A conflict-only read (frames disagreed, no suspect flag) is offered only when exactly one
 * spread fits ('conflict resolved by CP/HP'), never by nearest rounding. Fixtures are real reads of data/appraisal_import.json.
 *   T1 lowSave keeps the low reads with a usable bar fraction (285 in the committed file) and marks the ones never trusted (suspect, conflict, CP doubt)
 *   T2 the twelve clean low reads: eleven exact fits, one nearest rounding (Gulpin), each with the right spread
 *   T3 counts over all 285 low reads, one roster row each: 226 exact, 31 nearest rounding, 28 none; and the app's unsureSpreadChoices agrees on every one
 *   T4 never in the tier: ivSuspect (Zacian 2155), conflict + suspect (Sneasel 851 although one spread fits), cpSuspect (Persian 74); a high-confidence read (Giratina, Ho-Oh, Xerneas) is not a low read
 *   T4b conflict-only reads: one fitting spread is offered (Zacian 2150, Groudon 2298), two stay ambiguous (Zekrom 2258, even with a clear nearest); over the committed file 171 likely, 114 stay in review
 *   T5 two near-equal spreads stay ambiguous (Gulpin's bar moved to a tie, and to 0.48 apart); 0.5 apart is the boundary and is nearest rounding
 *   T6 two roster rows with one name/CP/HP, two reads with one name/CP/HP: never in the tier
 *   T7 a row with any IV (owner-set, measured, estimated) is never a candidate
 *   T8 twinMerge: snapshot first, pins through applyMeasuredIv, tagged ivArbitrated, not owner-set; other rows and the twin tiers unchanged; MERGE counts the tier
 *   T9 the text line; a context without twinLows / the old two-argument call gives the same plan and text as before
 * USAGE: node scripts/test_low_reads.js
 * IMPORT_SRC=<path> points it at another copy of the source (used to prove the tests fail on the old one).
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.IMPORT_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const READS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'appraisal_import.json'), 'utf8'));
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
const store = {};
global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
const REAL = ['twinPairs', 'twinReads', 'twinLows', 'lowSave', 'twinText', 'twinFind', 'twinMerge', 'twinApply', 'twinVals', 'ivsOf', 'baseStatCandidates', 'applyMeasuredIv',
  'appraisalHintFromItem', 'spreadFitsStars', 'measuredSpreadOrder', 'unsureSpreadChoices', 'reviewRow'];
function mk(roster, o) {
  o = o || {};
  const calls = { order: [], commit: null };
  const ctx = { calls, mechanics: m, state: { ivOverrides: {}, removedIds: [], roster: [], addedPokemon: [], ...(o.state || {}) }, effectiveRosterForMatch: () => roster,
    isShadow: () => false, littleCupEligible: () => false,
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    commitBaked(ov, extra) { calls.order.push('commit'); calls.commit = { ov, extra }; },
    autoSnapshot(reason, opts) { calls.order.push('snapshot'); calls.snap = [reason, opts]; return new Promise(r => setTimeout(() => { calls.order.push('snapshot-done'); r(true); }, 5)); } };
  REAL.forEach(n => { if (o.skip && o.skip.includes(n)) return; const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const pending = [];
const guarded = (name, fn) => { try { const r = fn(); if (r && r.then) pending.push(r.catch(e => t.ok(name + ' ran without error', false, e.message))); } catch (e) { t.ok(name + ' ran without error', false, e.message); } };
const keyOf = r => r.name + ' ' + r.cp + '/' + r.hp;
const real = (name, cp, hp) => { const r = READS.find(x => x.name === name && x.cp === cp && x.hp === hp); if (!r) throw new Error('fixture missing: ' + name + ' ' + cp + '/' + hp); return r; };
let n = 100;
const row = (r, o) => ({ idx: ++n, name: r.name, dex: m.resolveDexByName(r.name), form: null, cp: r.cp, hp: r.hp, great: {}, ultra: {}, little: {}, ...o });
const lowsOf = items => { const c = mk([]); if (typeof c.lowSave !== 'function') return []; c.lowSave(items); return c.state.twinLows || []; };
const plan = (roster, reads, lows) => { const c = mk(roster); return typeof c.twinPairs === 'function' ? c.twinPairs(roster, reads || [], lows) : { pairs: [], likely: [], ambig: -1, missing: true }; };
const likelyOf = (r, o) => { const rw = row(r, o); const p = plan([rw], [], lowsOf([r])); return { p, rw, hit: (p.likely || [])[0] }; };

const isLow = r => r.barConfidence === 'low';
const flagged = r => !!(r.ivSuspect || r.ivConflict || r.cpSuspect);
const LOW = READS.filter(isLow), CLEAN = LOW.filter(r => !flagged(r));

// ---- T1 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T1', () => {
  const lows = lowsOf(READS);
  eq('T1 lowSave keeps every low read of the committed file', lows.length, 285);
  eq('T1 197 are trusted (12 clean + 185 conflict-only, marked c), 88 are marked never trusted', [lows.filter(l => !l.x).length, lows.filter(l => !l.x && l.c).length, lows.filter(l => l.x).length], [197, 185, 88]);
  const z = lows.find(l => l.name === 'Zacian' && l.cp === 2155);
  eq('T1 a kept read carries its spread, bar fractions and candidate sets', z && [z.ivs, z.raw, z.sets, z.x, z.c], [[14, 15, 13], [14.002, 15.0, 12.755], [[14], [15], [13, 12]], 1, 0]);
  eq('T1 a high-confidence read is not kept', lows.filter(l => l.name === 'Giratina' || l.name === 'Ho-Oh' || l.name === 'Xerneas').length, 0);
  eq('T1 a read with no usable bar fractions is not kept', lowsOf([{ ...CLEAN[0], barRaw: null }, { ...CLEAN[0], barRaw: [1, 2] }]).length, 0);
  const c = mk([]); if (typeof c.lowSave === 'function') { c.lowSave(READS); c.state.twinLows = null; eq('T1 the browser copy comes back when the state is empty', (c.twinLows() || []).length, 285); }
});

// ---- T2 ------------------------------------------------------------------------------------------------------------------------------------
const EXPECT = { 'Scorbunny 828/103': [9, 15, 10, 'exact fit'], 'Bulbasaur 756/97': [7, 8, 15, 'exact fit'], 'Gulpin 79/47': [6, 9, 15, 'nearest rounding'], 'Pawniard 473/63': [15, 10, 10, 'exact fit'],
  'Passimian 562/81': [7, 15, 7, 'exact fit'], 'Frillish 510/80': [10, 15, 10, 'exact fit'], 'Sandygast 260/58': [9, 15, 9, 'exact fit'], 'Skwovet 58/37': [1, 13, 3, 'exact fit'],
  'Snorlax 1160/162': [15, 7, 8, 'exact fit'], 'Bulbasaur 230/51': [7, 15, 8, 'exact fit'], 'Meowth 313/68': [15, 12, 13, 'exact fit'], 'Scrafty 1353/111': [7, 9, 15, 'exact fit'] };
guarded('T2', () => {
  eq('T2 the file has these twelve clean low reads', CLEAN.map(keyOf).sort(), Object.keys(EXPECT).sort());
  CLEAN.forEach(r => {
    const { hit } = likelyOf(r), w = EXPECT[keyOf(r)];
    eq('T2 ' + keyOf(r), hit ? [...hit.ivs, hit.tag] : null, w);
  });
  const rows = CLEAN.map(r => row(r)), p = plan(rows, [], lowsOf(READS));
  eq('T2 all twelve rows at once: 12 likely, none ambiguous', [p.likely.length, p.ambig], [12, 0]);
  eq('T2 11 exact fit, 1 nearest rounding', [p.likely.filter(x => x.tag === 'exact fit').length, p.likely.filter(x => x.tag === 'nearest rounding').length], [11, 1]);
});

// ---- T3 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T3', () => {
  const lows = lowsOf(READS).map(l => ({ ...l, x: 0, c: 0 })), tally = { exact: 0, nearest: 0, none: 0 };
  let agree = 0;
  LOW.forEach(r => {
    const rw = row(r), c = mk([rw]), p = c.twinPairs([rw], [], lows.filter(l => keyOf(l) === keyOf(r))), tag = p.likely[0] && p.likely[0].tag;
    tally[tag === 'exact fit' ? 'exact' : tag ? 'nearest' : 'none']++;
    const ch = c.unsureSpreadChoices(rw, r);   // the app's own candidate filter
    if ((ch.length === 1) === (tag === 'exact fit') && (ch.length === 0) === (!tag) && (!tag || ch.some(x => String(x.spread) === String(p.likely[0].ivs)))) agree++;
  });
  eq('T3 over all 285 low reads (flags ignored): exact fit / nearest rounding / none', tally, { exact: 226, nearest: 31, none: 28 });
  eq('T3 unsureSpreadChoices agrees on every read', agree, 285);
});

// ---- T4 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T4', () => {
  [['Zacian', 2155, 123, 'ivSuspect'], ['Sneasel', 851, 81, 'ivSuspect'], ['Persian', 74, 91, 'cpSuspect']].forEach(([nm, cp, hp, why]) => {
    const r = real(nm, cp, hp), { p } = likelyOf(r);
    ok('T4 ' + nm + ' ' + cp + ' is a low read with ' + why, isLow(r) && r[why] === true);
    eq('T4 ' + nm + ' ' + cp + ' (' + why + ') stays out, counted as staying in review', [p.likely.length, p.ambig], [0, 1]);
  });
  ok('T4 Sneasel 851 is conflict + suspect', real('Sneasel', 851, 81).ivConflict === true);
  [['Giratina', 1900, 178], ['Ho-Oh', 2302, 138], ['Xerneas', 2680, 174]].forEach(([nm, cp, hp]) => {
    const r = real(nm, cp, hp), lows = lowsOf([r]), p = plan([row(r)], [], lows);
    ok('T4 ' + nm + ' ' + cp + ' is a high-confidence read, so not a low read', !isLow(r) && lows.length === 0);
    eq('T4 ' + nm + ' ' + cp + ' is not in the tier', [p.likely.length, p.ambig], [0, 0]);
  });
});

guarded('T4b', () => {
  [['Zacian', 2150, 123], ['Groudon', 2298, 129]].forEach(([nm, cp, hp]) => {
    const r = real(nm, cp, hp), { hit, rw } = likelyOf(r);
    ok('T4b ' + nm + ' ' + cp + ' is a conflict-only low read', isLow(r) && r.ivConflict === true && !r.ivSuspect && !r.cpSuspect);
    const only = [], sol = m.solveIVs(m.BASE_STATS[rw.dex], cp, hp) || [];
    r.ivCandidateSets[0].forEach(a => r.ivCandidateSets[1].forEach(d => r.ivCandidateSets[2].forEach(s => { if (sol.some(c => c.atkIV === a && c.defIV === d && c.staIV === s)) only.push([a, d, s]); })));
    eq('T4b ' + nm + ' ' + cp + ' exactly one candidate spread fits CP/HP (by the game formula)', only.length, 1);
    eq('T4b ' + nm + ' ' + cp + ' is offered that spread, tagged conflict resolved by CP/HP', hit ? [hit.ivs, hit.tag] : null, [only[0], 'conflict resolved by CP/HP']);
  });
  const z = real('Zekrom', 2258, 129), { p } = likelyOf(z);
  eq('T4b Zekrom 2258: two spreads fit, a clear nearest does not count for a conflict read', [p.likely.length, p.ambig], [0, 1]);
  const all = plan(LOW.map(r => row(r)), [], lowsOf(READS));
  eq('T4b committed file, every low read as a row: 171 likely (12 clean, 159 conflict-only), 114 stay in review', [all.likely.length, all.likely.filter(x => x.tag === 'conflict resolved by CP/HP').length, all.ambig], [171, 159, 114]);
  eq('T4b of them 11 exact fit and 1 nearest rounding come from clean reads', [all.likely.filter(x => x.tag === 'exact fit').length, all.likely.filter(x => x.tag === 'nearest rounding').length], [11, 1]);
});

// ---- T5 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T5', () => {
  const g = real('Gulpin', 79, 47), at = sta => ({ ...g, barRaw: [g.barRaw[0], g.barRaw[1], sta] });
  const cases = [[14.789, 'nearest rounding'], [14.75, 'nearest rounding'], [14.74, null], [14.5, null], [14.26, null]];
  cases.forEach(([sta, want]) => {
    const { hit, p } = likelyOf(at(sta));
    eq('T5 Gulpin 79/47 with the HP bar at ' + sta + ' (15 vs 14 both fit CP/HP)', hit ? hit.tag : null, want);
    if (!want) eq('T5 ... stays in review', [p.likely.length, p.ambig], [0, 1]);
  });
});

// ---- T6 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T6', () => {
  const r = real('Scorbunny', 828, 103), lows = lowsOf([r]);
  const two = plan([row(r), row(r)], [], lows);
  eq('T6 two rows with one name/CP/HP: neither is in the tier', [two.likely.length, two.ambig], [0, 2]);
  const dupRead = plan([row(r)], [], lows.concat(lows));
  eq('T6 two reads with one name/CP/HP: the row is not in the tier', [dupRead.likely.length, dupRead.ambig], [0, 1]);
  const one = plan([row(r), row(r, { cp: 900 })], [], lows);
  eq('T6 a second row with a different CP does not matter', one.likely.length, 1);
});

// ---- T7 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T7', () => {
  const r = real('Scorbunny', 828, 103);
  [['owner-set IV', { atkIV: 9, defIV: 15, staIV: 10, ivManual: true, ivMeasured: true }], ['measured IV', { atkIV: 3, defIV: 3, staIV: 3, ivMeasured: true }],
    ['estimated IV', { atkIV: 9, defIV: 15, staIV: 10, ivSolved: true }]].forEach(([nm, o]) => {
    const { p } = likelyOf(r, o);
    eq('T7 a row with an ' + nm + ' is not in the tier', [p.likely.length, p.ambig], [0, 0]);
  });
});

// ---- T8 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T8', async () => {
  const rows = CLEAN.map(r => row(r)), zac = row(real('Zacian', 2155, 123)), measured = row(real('Zacian', 2158, 121), { atkIV: 14, defIV: 15, staIV: 11, ivMeasured: true });
  const roster = rows.concat([zac, measured]), c = mk(roster, { state: { twinLows: lowsOf(READS), rcProvenList: [] } });
  if (typeof c.twinMerge !== 'function') { ok('T8 twinMerge exists', false); return; }
  c.twinFind();
  eq('T8 FIND TWINS previews and applies nothing', [c.calls.commit, c.state.twinPlan.likely.length], [null, 12]);
  eq('T8 MERGE counts the likely tier', c.twinVals().mergeLabel, 'MERGE 12 TWINS');
  c.twinMerge();
  eq('T8 nothing is written before the snapshot is taken', c.calls.order, ['snapshot']);
  await new Promise(r => setTimeout(r, 30));
  eq('T8 snapshot first, then the commit', c.calls.order, ['snapshot', 'snapshot-done', 'commit']);
  const ov = c.calls.commit.ov, scor = rows.find(r => r.name === 'Scorbunny'), gul = rows.find(r => r.name === 'Gulpin');
  eq('T8 Scorbunny pinned 9/15/10, measured, tagged ivArbitrated, not owner-set', [ov[scor.idx].atkIV, ov[scor.idx].defIV, ov[scor.idx].staIV, ov[scor.idx].ivMeasured, ov[scor.idx].ivArbitrated, !!ov[scor.idx].ivManual], [9, 15, 10, true, true, false]);
  eq('T8 Gulpin pinned 6/9/15 (nearest rounding)', [ov[gul.idx].atkIV, ov[gul.idx].defIV, ov[gul.idx].staIV], [6, 9, 15]);
  eq('T8 twelve rows pinned, the suspect Zacian and the measured row are untouched', Object.keys(ov).map(Number).sort(), rows.map(r => r.idx).sort());
  ok('T8 the line says how many were likely', /\(12 likely\)/.test(c.calls.commit.extra.twinLine), c.calls.commit.extra.twinLine);
  eq('T8 only the tier ran: no row removed', c.calls.commit.extra.removedIds, []);
});

// ---- T9 ------------------------------------------------------------------------------------------------------------------------------------
guarded('T9', () => {
  const r = real('Gulpin', 79, 47), rw = row(r), c = mk([rw], { state: { twinLows: lowsOf([r]), rcProvenList: [] } });
  if (typeof c.twinFind !== 'function') { ok('T9 twinFind exists', false); return; }
  c.twinFind();
  const text = c.twinText(c.state.twinPlan);
  ok('T9 the line reads: likely: 1 (exact fit 0, nearest rounding 1, conflict resolved by CP/HP 0) · ambiguous: 0 stay in review', text.includes('likely: 1 (exact fit 0, nearest rounding 1, conflict resolved by CP/HP 0) · ambiguous: 0 stay in review'), text);
  ok('T9 the row is listed with its spread and tag', text.includes('- Gulpin CP 79 / 47 HP → IV 6/9/15 · nearest rounding'), text);
  const old = mk([rw], { skip: ['twinLows', 'lowSave'], state: { rcProvenList: [] } });
  old.twinFind();
  eq('T9 a context without twinLows: no tier, no error', old.state.twinPlan && old.state.twinPlan.likely, undefined);
  const two = c.twinPairs([rw], []);
  eq('T9 the two-argument call has no tier', [two.likely, two.ambig], [undefined, undefined]);
  ok('T9 its text has no LIKELY section', !/likely/i.test(c.twinText(two)));
  const bare = mk([rw], { skip: ['ivsOf', 'baseStatCandidates'] });
  eq('T9 without ivsOf / baseStatCandidates the same tier comes out', (bare.twinPairs([rw], [], lowsOf([r])).likely || []).map(x => x.ivs), [[6, 9, 15]]);
});

Promise.all(pending).then(() => t.exit());
