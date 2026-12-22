#!/usr/bin/env node
/**
 * test_trade_keep_cut.js - Suggest trades never offers a Pokemon the app would keep, whatever the Keep best cut.
 *   K1 a copy with ANY keep reason (hard or soft) is not offered, even when the cut lets its soft reasons go (keepReasons says [] for it)
 *   K2 a tie for the top IV at 98%+ protects one copy: the same one in every roster order   K3 search strings never select a row that is not ticked
 *   (a row with unknown IVs matches any star term in the game): property test on 3,000 dense rosters   K4 bulkForTrade skips what the app would keep,
 *   says how many and why, and "mark anyway" is a second choice; unmarking is never held back   K5 the real page: the worth list does not change with the cut target
 * USAGE: node scripts/test_trade_keep_cut.js     SCOUT_SRC=<path> runs K1-K4 on another copy of the source; SCOUT_INDEX=<abs path> runs K5 on another page
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(REPO, 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const real = loadMechanicsContext().m;
const M = {}; ['tradeSuggestions', 'tradeKeepReasons', 'isolationStrings', 'starsOf', 'bulkForTrade', 'patchEach'].forEach(n => { M[n] = method(n); });
const need = ['tradeSuggestions', 'isolationStrings', 'starsOf', 'bulkForTrade', 'patchEach'];
t.ok('K0 the methods exist', need.every(n => M[n]), need.filter(n => !M[n]));
t.ok('K0 tradeKeepReasons exists (the full keep reasons, ignoring the cut)', !!M.tradeKeepReasons);
if (!need.every(n => M[n])) t.exit();

let seq = 0;
const mon = o => ({ idx: 'i' + (++seq), name: 'Pawniard', dex: 624, form: '', cp: 1000, ivAvg: 50, atk: 5, def: 5, sta: 5, ...o });
const idxs = r => r.groups.reduce((a, g) => a.concat(g.rows.map(x => x.idx)), []);
// full: idx -> every reason the app would keep it for if no cut applied; cutSoft: idx -> true when the Keep best cut lets its soft reasons go
function mk(full, cutSoft) {
  const ctx = { state: {}, mechanics: { speciesClassFor: d => real.speciesClassFor(d) }, full: full || {}, cutSoft: cutSoft || {},
    setState() { throw new Error('setState called'); },
    keepContext(r) { return { r }; },
    keepKey(p) { return p.dex + '_' + String(p.form || '').toLowerCase(); },
    keepFull(p) { const all = (p.shiny ? ['Shiny'] : []).concat(this.full[p.idx] || []); return { all, soft: all.filter(x => /^(Best |Master League)/.test(x)), hard: all.filter(x => !/^(Best |Master League)/.test(x)) }; },
    keepReasons(p) { const f = this.keepFull(p); return this.cutSoft[p.idx] ? f.hard : f.all; },   // what the float cut leaves
    bestRank(p) { return p.rank || 0; }, ivsOf(p) { return [p.atk, p.def, p.sta]; },
    isShadow(p) { return p.shadowPurified === '1'; }, isPurified(p) { return p.shadowPurified === '2'; },
    memoDeps() { return [1]; }, sameDeps(a, b) { return JSON.stringify(a) === JSON.stringify(b); } };
  ctx.tradeSuggestions = M.tradeSuggestions.bind(ctx); if (M.tradeKeepReasons) ctx.tradeKeepReasons = M.tradeKeepReasons.bind(ctx);
  return ctx;
}

// K1: the cut says [] for a best-league-copy extra; the trade list must still hold it back. Run at several "cuts".
{ const best = mon({ ivAvg: 99, cp: 1500 }), league = mon({ ivAvg: 40, cp: 1400 }), master = mon({ ivAvg: 30, cp: 1300 }), plain = mon({ ivAvg: 20, cp: 1200 }), hard = mon({ ivAvg: 10, cp: 1100 });
  const all = [best, league, master, plain, hard];
  const full = { [league.idx]: ['Best Ultra League copy'], [master.idx]: ['Master League tier S'], [hard.idx]: ['Raid attacker role', 'Favourite'] };
  [{}, { [league.idx]: true, [master.idx]: true }, { [league.idx]: true, [master.idx]: true, [hard.idx]: true }].forEach((cut, i) => {
    const x = mk(full, cut), r = x.tradeSuggestions(all, {});
    t.eq('K1 cut #' + i + ': only copies with no keep reason at all are offered', idxs(r), [plain.idx, best.idx]);
  });
  const a = mk(full, {}).tradeSuggestions(all, {}), b = mk(full, { [league.idx]: true, [master.idx]: true }).tradeSuggestions(all, {});
  t.eq('K1 the offered rows do not depend on the cut', idxs(a), idxs(b));
  const c = mk(full, {}); c.keepFull = undefined; c.tradeKeepReasons = undefined; c.keepReasons = p => full[p.idx] || [];
  t.ok('K1 a context without the helper falls back to keepReasons', idxs(c.tradeSuggestions(all, {})).indexOf(plain.idx) >= 0); }

// K2: two 98% copies tie for the top IV (sum 44) while a lower-IV copy has the better league rank (so it is the kept one): one tied copy stays too,
// always the same one (better(): league rank, IV, higher CP, then idx), in any roster order
{ const mk98 = (o) => mon({ atk: 15, def: 15, sta: 14, ivAvg: 97.8, ...o });
  const a = mk98({ cp: 1000 }), b = mk98({ cp: 1200 }), low = mon({ atk: 5, def: 5, sta: 5, ivAvg: 33, cp: 1300, rank: 9 }), low2 = mon({ atk: 4, def: 5, sta: 5, ivAvg: 31, cp: 900 });
  const all = [a, b, low, low2];
  const perms = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 0, 3, 2], [2, 3, 0, 1], [1, 3, 0, 2]];
  const seen = new Set(), kept = new Set();
  perms.forEach(p => { const roster = p.map(i => all[i]), r = mk({}, {}).tradeSuggestions(roster, {}), got = idxs(r);
    seen.add(JSON.stringify(got.slice().sort()));
    const k = [a, b].filter(q => got.indexOf(q.idx) < 0); kept.add(k.map(q => q.idx).join(','));
    t.ok('K2 exactly one of the two tied 98% copies is not offered', k.length === 1, got);
    t.ok('K2 the keeping line names the highest-IV rule', /Highest IV copy/.test(r.groups[0].keepLine), r.groups[0].keepLine); });
  t.eq('K2 the same offered set in every roster order', seen.size, 1);
  t.eq('K2 the same copy stays in every roster order', kept.size, 1);
  const hund = [mon({ atk: 15, def: 15, sta: 15, ivAvg: 100, cp: 900 }), mon({ atk: 15, def: 15, sta: 15, ivAvg: 100, cp: 950 }), mon({ ivAvg: 10, cp: 800 })];
  t.eq('K2 two hundos: one stays, one low copy and one hundo are the extras', idxs(mk({}, {}).tradeSuggestions(hund, {})).length, 2);
  const tie97 = [mon({ atk: 15, def: 14, sta: 14, ivAvg: 95.6, cp: 900 }), mon({ atk: 15, def: 14, sta: 14, ivAvg: 95.6, cp: 950 }), mon({ ivAvg: 10, cp: 800 })];
  t.eq('K2 a tie below 98% protects nothing extra (unchanged)', idxs(mk({}, {}).tradeSuggestions(tie97, {})).length, 2); }

// K3: property test. The game search is name & cp & stars, each an OR list; a row with unknown IVs still has real stars in the game.
{ const iso = M.isolationStrings, stars = M.starsOf;
  let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const NAMES = ['pidgey', 'pidgeot', 'mew', 'mewtwo', 'pawniard', 'vulpix'];
  const game = (text, roster) => { const [n, c, s] = text.split(' & '); const N = n.split(','), C = c.split(',').map(x => +x.slice(2)), S = s ? s.split(',').map(x => +x[0]) : null;
    return roster.filter(r => N.includes(r.name) && C.includes(r.cp) && (!S || S.includes(r.trueStars))); };
  let leaks = 0, missed = 0, trials = 0, unknownRows = 0, ex = null;
  for (let tr = 0; tr < 3000; tr++) {
    const roster = [], N = 5 + rnd(40);
    for (let i = 0; i < N; i++) { const iv = [rnd(16), rnd(16), rnd(16)], known = rnd(5) > 0, sum = iv[0] + iv[1] + iv[2];
      if (!known) unknownRows++;
      roster.push({ idx: 'r' + i, name: NAMES[rnd(NAMES.length)], cp: 100 + rnd(12) * 10, ivs: known ? iv : null, trueStars: sum >= 45 ? 4 : sum >= 37 ? 3 : sum >= 30 ? 2 : sum >= 23 ? 1 : 0 }); }
    const ctx = { effectiveRosterForMatch: () => roster, ivsOf: p => p.ivs, needsAppraisal: p => !p.ivs };
    ctx.starsOf = stars.bind(ctx);
    const ticked = roster.filter(() => rnd(3) === 0), ok = new Set(ticked.map(p => p.idx));
    const r = iso.call(ctx, ticked, ok); trials++;
    const got = new Set();
    r.batches.forEach(b => game(b.text, roster).forEach(x => { got.add(x.idx); if (!ok.has(x.idx)) { leaks++; if (!ex) ex = { text: b.text, leaked: x.idx }; } }));
    const man = new Set(r.manual.map(p => p.idx)); ticked.forEach(p => { if (!got.has(p.idx) && !man.has(p.idx)) missed++; });
  }
  t.ok('K3 the property test really had unknown-IV rows', unknownRows > 3000, unknownRows);
  t.eq('K3 no string selects a row that is not ticked (3,000 dense rosters)', leaks, 0);
  t.eq('K3 every ticked row is in a string or on the by-hand list', missed, 0);
  // a ticked row with unknown IVs next to an unticked row of the same name and CP: not selectable by a string, so it goes by hand
  const roster = [{ idx: 'u', name: 'mew', cp: 500, ivs: null, trueStars: 3 }, { idx: 'k', name: 'mew', cp: 500, ivs: [15, 15, 15], trueStars: 4 }];
  const ctx = { effectiveRosterForMatch: () => roster, ivsOf: p => p.ivs, needsAppraisal: p => !p.ivs }; ctx.starsOf = stars.bind(ctx);
  const r = iso.call(ctx, [roster[1]], new Set(['k']));
  t.eq('K3 a known-star row that an unknown-IV row would also match is listed by hand, not given a leaking string', [r.batches.length, r.manual.map(p => p.idx)], [0, ['k']]); }

// K4: bulkForTrade
{ const roster = [mon({ idx: 'a', name: 'Aron' }), mon({ idx: 'b', name: 'Bulbasaur' }), mon({ idx: 'c', name: 'Charmander' })];
  const full = { b: ['Favourite'], c: ['Best Great League copy'] };
  const make = o => { const c = { calls: { undo: [], confirm: null }, state: { ivOverrides: {}, selectedIdx: ['a', 'b', 'c'] }, roster: roster.map(p => ({ ...p })),
    effectiveRosterForMatch() { return this.roster.map(p => ({ ...p, ...(this.state.ivOverrides[p.idx] || {}) })); },
    offerUndo(label) { this.calls.undo.push(label); }, haptic() {}, closeConfirm() { this.calls.confirm = null; }, askConfirm(x) { this.calls.confirm = x; },
    patchEach(ids, patch) { ids.forEach(i => { this.state.ivOverrides[i] = { ...(this.state.ivOverrides[i] || {}), ...patch }; }); this.state.selectedIdx = []; },
    keepContext() { return {}; }, keepFull(p) { return { all: full[p.idx] || [] }; }, keepReasons(p) { return full[p.idx] || []; }, ...(o || {}) };
    c.bulkForTrade = M.bulkForTrade.bind(c); if (M.tradeKeepReasons) c.tradeKeepReasons = M.tradeKeepReasons.bind(c); return c; };
  const marked = c => c.roster.map(p => !!(c.state.ivOverrides[p.idx] || {}).forTrade).join(',');
  let c = make(); c.bulkForTrade();
  t.ok('K4 nothing is marked until the person answers; the sheet says how many are ones to keep', marked(c) === 'false,false,false' && !!c.calls.confirm && /^2 of 3 selected/.test(c.calls.confirm.title), c.calls.confirm && c.calls.confirm.title);
  t.ok('K4 the sheet names the reasons', !!c.calls.confirm && /Bulbasaur \(Favourite\)/.test(c.calls.confirm.message) && /Charmander \(Best Great League copy\)/.test(c.calls.confirm.message), c.calls.confirm && c.calls.confirm.message);
  if (!c.calls.confirm) c.calls.confirm = { actions: [{ run() {} }, { run() {} }] };
  c.calls.confirm.actions[0].run();
  t.eq('K4 the default action marks only the unprotected one', marked(c), 'true,false,false');
  t.ok('K4 the toast says how many were skipped and why', /^Marked 1 for trade, skipped 2 you would keep \(Favourite, Best Great League copy\)$/.test(c.calls.undo[0]), c.calls.undo[0]);
  c = make(); c.bulkForTrade(); if (c.calls.confirm) c.calls.confirm.actions[1].run();
  t.eq('K4 "mark all anyway" marks all three', marked(c), 'true,true,true');
  c = make(); c.state.selectedIdx = ['b']; c.bulkForTrade();
  t.ok('K4 only protected ones selected: the sheet has just the explicit choice', !!c.calls.confirm && c.calls.confirm.actions.length === 1 && /ANYWAY/.test(c.calls.confirm.actions[0].label), c.calls.confirm && c.calls.confirm.actions.map(x => x.label));
  c = make(); c.roster.forEach(p => { c.state.ivOverrides[p.idx] = { forTrade: true }; }); c.bulkForTrade();
  t.ok('K4 unmarking is never held back', marked(c) === 'false,false,false' && !c.calls.confirm && /^Unmarked 3 for trade$/.test(c.calls.undo[0]), c.calls.undo);
  c = make(); c.state.selectedIdx = ['a']; c.bulkForTrade();
  t.ok('K4 an unprotected selection marks at once with the old toast', marked(c) === 'true,false,false' && !c.calls.confirm && c.calls.undo[0] === 'Marked 1 for trade', c.calls.undo);
  c = make({ keepContext: undefined }); delete c.keepContext; c.bulkForTrade();
  t.eq('K4 a context without the keep check marks everything (fallback)', marked(c), 'true,true,true'); }

// K5: the real page (Chromium): the worth list is the same at every cut target, and no row has any keep reason
(async () => {
  let session, close;
  try { ({ session, close } = require('./qa/qa_lib')); } catch (e) { t.ok('K5 qa_lib loads', false, String(e)); t.exit(); }
  const lines = fs.readFileSync(path.join(__dirname, 'fixtures', 'qa_roster.csv'), 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
  const base = lines[2].split(',');
  const extra = [];
  [['Mewtwo', '150'], ['Garchomp', '445'], ['Tyranitar', '248']].forEach(([nm, dex], k) => { for (let i = 0; i < 9; i++) { const c = base.slice(); c[0] = String(900 + k * 10 + i); c[1] = nm; c[3] = dex; c[5] = String(2400 - i * 90); c[7] = String((i * 3) % 16); c[8] = String(15 - i); c[9] = String(12 + (i % 4)); c[10] = String(((i * 3) % 16 + 15 - i + 12 + (i % 4)) / 45 * 100); c[15] = ''; extra.push(c.join(',')); } });
  const CSV = path.join(os.tmpdir(), 'scout-trade-keepcut-' + process.pid + '.csv');
  fs.writeFileSync(CSV, lines.concat(extra).join('\n') + '\n');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: false, width: 390, height: 844, feed: false });
  await s.load(CSV);
  const read = async target => { await s.set({ cutTarget: target }); await s.page.waitForTimeout(250);
    return s.logic(l => { const tw = l.tradeWorthCurrent(), ros = l.effectiveRosterForMatch(), ctx = l.keepContext(ros), by = new Map(ros.map(p => [String(p.idx), p]));
      return { rows: tw.rows.map(r => String(r.idx)).sort(), extras: l.tradeSugCurrent().total, kept: tw.rows.filter(r => { const p = by.get(String(r.idx)); return l.keepFull(p, ctx).all.filter(x => !(p.shiny && x === 'Shiny')).length; }).length }; }); };
  const res = {}; for (const target of [1, 10, 40, 300, 100000]) res[target] = await read(target);
  t.ok('K5 the roster has extras to judge', res[100000].extras > 0, res[100000]);
  Object.keys(res).forEach(k => t.eq('K5 cut ' + k + ': no worth row has any keep reason', res[k].kept, 0));
  Object.keys(res).forEach(k => t.eq('K5 cut ' + k + ': same worth rows as with no cut', res[k].rows, res[100000].rows));
  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  try { fs.unlinkSync(CSV); } catch (e) { /* ignore */ }
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
