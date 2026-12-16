#!/usr/bin/env node
/**
 * test_trade_worth.js - tradeWorth(roster, opts): of the extras tradeSuggestions finds, only those worth trading are listed, with reasons.
 *   W1 plain extras never listed   W2 shiny   W3 hundo / 98%+ (known IVs only)   W4 PvP meta S/A (Great, Ultra, Master)   W5 Legendary + regional,
 *   Mythical never   W6 reason order and several reasons   W7 counts per reason, plain count   W8 nothing ticked, Tick all shown / Clear act on shown rows,
 *   cap 30 + Show more   W9 wiring (no pre-tick, honest header, mark only writes ticked rows)
 * USAGE: node scripts/test_trade_worth.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return { body: SRC.slice(open + 1, j), fn: new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j)) };
}
const real = loadMechanicsContext().m;
const sug = method('tradeSuggestions'), worth = method('tradeWorth'), vals = method('tradeSugVals');
t.ok('W0 tradeWorth exists', !!worth && !!sug && !!vals);
if (!worth) t.exit();
t.ok('W0 the compute never calls setState', !/setState\s*\(/.test(worth.body));

let seq = 0;
const mon = (o) => ({ idx: 'i' + String(++seq).padStart(3, '0'), name: 'Pawniard', dex: 624, form: '', cp: 1000, ivAvg: 50, atkIV: 5, defIV: 5, staIV: 5, ivMeasured: true, ...o });
function mk(state) {
  const ctx = { state: state || {}, mechanics: real, setCalls: [],
    setState(p) { this.setCalls.push(p); Object.assign(this.state, p); },
    keepContext() { return {}; }, keepKey(p) { return p.dex + '_' + String(p.form || '').toLowerCase(); },
    keepReasons(p) { return p.shiny ? ['Shiny'] : []; }, bestRank() { return 0; },
    ivsOf(p) { return Number.isFinite(p.atkIV) ? [p.atkIV, p.defIV, p.staIV] : null; },
    needsAppraisal(p) { return !p.ivMeasured && !p.ivManual; },
    isShadow() { return false; }, isPurified() { return false; }, memoDeps() { return [1]; }, sameDeps(a, b) { return JSON.stringify(a) === JSON.stringify(b); } };
  ctx.tradeSuggestions = sug.fn.bind(ctx); ctx.tradeWorth = worth.fn.bind(ctx);
  return ctx;
}
// a species with several copies: the first (best IV) is kept, the rest are the extras under test
const pair = (o, keeper) => [mon({ ...(keeper || {}), ...o, ivAvg: 99, atkIV: 15, defIV: 15, staIV: 14, shiny: o.shiny }), mon({ ...o })];
const ids = r => r.rows.map(x => x.idx);

{ const l = [mon({}), mon({}), mon({})], r = mk().tradeWorth(l, {});
  t.eq('W1 plain extras are never listed', [r.worth, r.extras, r.plain], [0, 2, 2]); }
{ const a = mon({ shiny: true, atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100 }), b = mon({ shiny: true, atkIV: 1, defIV: 1, staIV: 1 }), r = mk().tradeWorth([a, b], {});
  t.eq('W2 an extra shiny is listed, the best shiny is kept', [ids(r), r.rows[0].why], [[b.idx], ['shiny']]); }
{ const keep = mon({ atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100 }), h = mon({ atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100 }), n98 = mon({ atkIV: 15, defIV: 15, staIV: 14 }), n97 = mon({ atkIV: 15, defIV: 14, staIV: 13 }), unk = mon({ atkIV: 15, defIV: 15, staIV: 15, ivMeasured: false }), none = mon({ atkIV: undefined, defIV: undefined, staIV: undefined });
  const r = mk().tradeWorth([keep, h, n98, n97, unk, none], {});
  t.eq('W3 hundo and 98%+ listed; 97%, estimated and unknown IVs are not', ids(r).sort(), [h.idx, n98.idx].sort());
  t.eq('W3 tags', r.rows.map(x => x.tags).sort(), ['Hundo', 'IV 98%']); }
{ const az = [mon({ dex: 184, name: 'Azumarill', ivAvg: 90 }), mon({ dex: 184, name: 'Azumarill' })], me = [mon({ dex: 308, name: 'Medicham', ivAvg: 90 }), mon({ dex: 308, name: 'Medicham' })], pw = [mon({ ivAvg: 90 }), mon({})];
  const x = mk(), r = x.tradeWorth(az.concat(me, pw), {});
  t.eq('W4 spares of S and A tier species listed, a C tier species not', ids(r).sort(), [az[1].idx, me[1].idx].sort());
  t.ok('W4 reason is PvP meta', r.rows.every(y => y.why.join() === 'meta')); }
{ const L = [mon({ dex: 150, name: 'Mewtwo', ivAvg: 90 }), mon({ dex: 150, name: 'Mewtwo' })], M = [mon({ dex: 151, name: 'Mew', ivAvg: 90 }), mon({ dex: 151, name: 'Mew' })], T = [mon({ dex: 128, name: 'Tauros', ivAvg: 90 }), mon({ dex: 128, name: 'Tauros' })];
  const x = mk(), r = x.tradeWorth(L.concat(M, T), {});
  t.eq('W5 Legendary and region-locked listed, Mythical never', ids(r).sort(), [L[1].idx, T[1].idx].sort());
  t.eq('W5 tags', r.rows.map(y => y.tags).sort(), ['Legendary', 'Regional']);
  const G = [mon({ dex: 222, name: 'Corsola', form: 'Galarian', ivAvg: 90 }), mon({ dex: 222, name: 'Corsola', form: 'Galarian' })];
  t.eq('W5 a Galarian Corsola is not region-locked', x.tradeWorth(G, {}).rows.map(y => y.tags).join().indexOf('Regional'), -1);
  t.eq('W5 Legendary off drops it', ids(x.tradeWorth(L.concat(M, T), { legend: false })), [T[1].idx]); }
{ const k = mon({ dex: 150, name: 'Mewtwo', ivAvg: 100, atkIV: 15, defIV: 15, staIV: 15, shiny: true }), a = mon({ dex: 150, name: 'Mewtwo', shiny: true, atkIV: 15, defIV: 15, staIV: 15 }), kb = mon({ dex: 184, name: 'Azumarill', ivAvg: 99, atkIV: 15, defIV: 15, staIV: 14 }), b = mon({ dex: 184, name: 'Azumarill' }), kc = mon({ dex: 150, name: 'Mewtwo', ivAvg: 99, atkIV: 15, defIV: 15, staIV: 14 }), c = mon({ dex: 150, name: 'Mewtwo' });
  const sh = mon({ dex: 25, name: 'Pikachu', shiny: true, atkIV: 15, defIV: 15, staIV: 15 }), sh2 = mon({ dex: 25, name: 'Pikachu', shiny: true, atkIV: 1, defIV: 1, staIV: 1 });
  const r = mk().tradeWorth([k, a, kb, b, kc, c, sh, sh2], {});
  t.eq('W6 order: shiny, hundo/98, legendary/regional, PvP meta', r.rows.map(y => y.why[0]), ['shiny', 'shiny', 'legend', 'meta'].slice(0, r.rows.length));
  t.ok('W6 several reasons on one row, strongest first', r.rows[0].why.length >= 2 && r.rows[0].why[0] === 'shiny', r.rows[0].why); }
{ const l = [mon({ shiny: true, atkIV: 15, defIV: 15, staIV: 15 }), mon({ shiny: true, atkIV: 1, defIV: 1, staIV: 1 }), mon({ dex: 150, name: 'Mewtwo', atkIV: 15, defIV: 15, staIV: 15 }), mon({ dex: 150, name: 'Mewtwo' }), mon({ dex: 25, name: 'Pikachu' }), mon({ dex: 25, name: 'Pikachu' }), mon({ dex: 25, name: 'Pikachu' })];
  const r = mk().tradeWorth(l, {});
  t.eq('W7 counts per reason', r.counts, { shiny: 1, hundo: 0, legend: 1, meta: 0 });
  t.eq('W7 worth / plain / extras', [r.worth, r.plain, r.extras], [2, 2, 4]);
  const x = mk(), q = x.tradeWorth(l, {}); t.ok('W7 cached', x.tradeWorth(l, {}) === q); }
// UI values
{ const keepers = [], ex = [];
  for (let i = 0; i < 70; i++) { keepers.push(mon({ dex: 5000 + i, name: 'S' + i, shiny: true, atkIV: 15, defIV: 15, staIV: 15 })); ex.push(mon({ dex: 5000 + i, name: 'S' + i, shiny: true, atkIV: 1, defIV: 1, staIV: 1 })); }
  const roster = keepers.concat(ex), x = mk({ tradeSugOpen: true, tradeSugShown: 30 });
  Object.assign(x, { effectiveRosterForMatch: () => roster, haptic() {}, offerUndo() {}, patchEach(i, p) { x.patched = { i, p }; } });
  x.tradeWorthCurrent = method('tradeWorthCurrent').fn.bind(x); x.tradeSugToggle = method('tradeSugToggle').fn.bind(x); x.tradeSugMark = method('tradeSugMark').fn.bind(x);
  const v = () => vals.fn.call(x);
  let o = v();
  t.eq('W8 nothing is pre-ticked', [o.tsRows.filter(r => r.on).length, o.tsMarkLabel, o.tsMarkOff], [0, 'Mark 0 for trade', true]);
  t.eq('W8 capped at 30, 40 left', [o.tsRows.length, o.tsLeft], [30, 40]);
  t.ok('W8 header says how many qualify and that plain extras stay transfer candidates', /^70 extras are worth trading/.test(o.tsCountLine) && /not suggested and stay transfer candidates/.test(o.tsNote), [o.tsCountLine, o.tsNote]);
  o.tsAll(); o = v();
  t.eq('W8 Tick all shown ticks the 30 shown only', [o.tsRows.filter(r => r.on).length, o.tsMarkLabel], [30, 'Mark 30 for trade']);
  o.tsShowMore(); o = v();
  t.eq('W8 Show more adds 30', [o.tsRows.length, o.tsLeft, o.tsRows.filter(r => r.on).length], [60, 10, 30]);
  o.tsNone(); o = v();
  t.eq('W8 Clear clears the shown rows', o.tsRows.filter(r => r.on).length, 0);
  o.tsRows[0].onToggle(); o = v();
  t.eq('W8 ticking one row', o.tsMarkLabel, 'Mark 1 for trade');
  o.tsMark();
  t.eq('W8 mark writes only the ticked row as forTrade', [x.patched.i.length, x.patched.p], [1, { forTrade: true }]);
  t.eq('W8 a filter with no rows hides nothing wrongly', v().tsChips.map(c => c.label), ['All 70', 'Shiny 70']); }
{ const x = mk({ tradeSugOpen: true }); Object.assign(x, { effectiveRosterForMatch: () => [mon({}), mon({})] }); x.tradeWorthCurrent = method('tradeWorthCurrent').fn.bind(x);
  const o = vals.fn.call(x);
  t.ok('W8 zero qualify says so in one line, no list', o.tsNoWorth && !o.tsHasRows && /None of your 1 extra is worth trading/.test(o.tsNoWorthText), o.tsNoWorthText); }
t.ok('W9 new UI-only state keys do not bust the memo', /'tradeSugOn', 'tradeSugWhy', 'tradeSugOpen'/.test(SRC));
t.ok('W9 tick state starts empty', /tradeSugOn: \[\], tradeSugWhy: ''/.test(SRC));
t.ok('W9 buttons are Tick all shown / Clear', /Tick all shown<\/button>.*Clear<\/button>/.test(SRC));
t.exit();
