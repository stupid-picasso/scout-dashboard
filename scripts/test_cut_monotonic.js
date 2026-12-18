#!/usr/bin/env node
/**
 * test_cut_monotonic.js - audit B4: the Keep-best-N cut line is monotonic in hard locks.
 * Favouriting any one copy must never ADD a Pokemon to the released set (keepReasons empty). Before the fix a new hard lock
 * (a favourite, or the best-two Mythical slot it frees) shrank the free pool, so the line moved and a different Pokemon was released.
 * Seeded random rosters (Mythical copies, soft-keep fillers), every copy favourited one at a time.
 * USAGE: node scripts/test_cut_monotonic.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
function body(sig) {
  const i = SRC.indexOf(sig), open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state) {
  const ctx = { mechanics: m, state: state || {}, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) return;   // a helper the source does not have yet (origin/main): the checks below fail instead of this loader
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
const FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tradeKeepReasons', 'protectedTopIv', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal'];
let nextIdx = 1;
const mon = (name, ivs, o) => { const [a, d, s] = ivs; return { idx: nextIdx++, name, dex: m.resolveDexByName(name), form: '', ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100, cp: 500, shadowPurified: '0', great: { rankPct: 50 }, ...o }; };
// league / Master hits are scripted per idx: lb = Map idx -> reason list, mb = Map idx -> {tier}
function env(roster, state, lb, mb, rk) {
  const stubs = {
    memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; }, roster,
    sizeProtected: () => false, sizeTagOf: () => '', hasRaidRole: () => false, maxTopFor: () => null, risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null,
    sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null, megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null,
    raidProfile: () => null, attackerCeilingOf: () => null, goodLeagues: () => [], masterRankFor: () => null, typesOf: () => [], starsOf: () => 0, ivsOf: p => [p.atkIV, p.defIV, p.staIV],
    bestRank: p => (rk && rk.get(p.idx)) || 0, leagueBestFor: p => (lb && lb.get(p.idx)) || [], masterBestFor: p => (mb && mb.get(p.idx)) || null
  };
  const ctx = make(FNS, stubs, { cutTarget: 300, ...state });
  return { ctx, c: ctx.keepContext(roster) };
}

let seed = 12345;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = a => a[Math.floor(rnd() * a.length)];
const SPECIES = ['Mew', 'Celebi', 'Zubat', 'Pidgey', 'Rattata', 'Spearow', 'Ekans', 'Oddish', 'Paras', 'Venonat', 'Diglett', 'Meowth'];
let fail = 0, cases = 0, shrunk = 0;
for (let t = 0; t < 40; t++) {
  nextIdx = 1;
  const n = 8 + Math.floor(rnd() * 10), ros = [];
  for (let i = 0; i < n; i++) { const iv = () => 13 + Math.floor(rnd() * 3); ros.push(mon(pick(SPECIES), [iv(), iv(), iv()], { cp: 100 + Math.floor(rnd() * 900) })); }
  const target = Math.max(1, n - 1 - Math.floor(rnd() * 3));
  const released = r => { const k = env(r, { cutTarget: target }, null, null); return new Set(r.filter(p => !k.ctx.keepReasons(p, k.c).length).map(p => p.idx)); };
  const base = released(ros);
  ros.forEach(fav => {
    const after = released(ros.map(p => p === fav ? { ...p, favorite: true } : p));
    cases++;
    if (after.size < base.size) shrunk++;
    const added = [...after].filter(i => !base.has(i));
    if (added.length) { fail++; if (fail < 6) console.log('FAIL seed-case ' + t + ' target ' + target + ': favouriting #' + fav.idx + ' ' + fav.name + ' newly released #' + added.join(',#')); }
  });
}
if (!shrunk) { fail++; console.log('FAIL: no case ever released anything (the property test proves nothing)'); }
console.log(cases + ' favourite toggles over 40 seeded rosters, ' + shrunk + ' shrank the released set, ' + fail + ' failures');
process.exit(fail ? 1 : 0);
