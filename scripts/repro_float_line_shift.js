#!/usr/bin/env node
/**
 * repro_float_line_shift.js - B4 (NOT a test, not wired into CI, no fix): why favouriting Pokemon you already keep can release others.
 * A Mythical's best two copies are hard locks; a favourite takes no slot, so favouriting the best copy promotes the third copy to the best two.
 * floatCut still has to release exactly `overBy` Pokemon from those with no hard lock, so a new hard lock moves the line up one place and
 * the Pokemon just above the old line is released. Prints the released set before and after.
 * USAGE: node scripts/repro_float_line_shift.js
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
const G = 'x';
let id = 1; const mew = (iv, cp, o) => mon('Mew', iv, { cp, ...o });
const mk = favA => {
  const a = mew([15, 15, 15], 600, { favorite: !!favA }), b = mew([12, 12, 12], 590), c = mew([9, 9, 9], 580);
  const fill = ['Zubat', 'Pidgey', 'Rattata', 'Spearow', 'Ekans', 'Oddish', 'Paras', 'Venonat', 'Diglett', 'Meowth'].map((n, i) => mon(n, [14, 14, 13], { cp: 100 + i * 10 }));   // soft keeps (IV 91%): only the cut can release them
  return { ros: [a, b, c, ...fill], a, b, c, fill };
};
const run = (favA, target) => {
  const { ros } = mk(favA), k = env(ros, { cutTarget: target }, null, null);
  return ros.filter(p => !k.ctx.keepReasons(p, k.c).length).map(p => p.name + ' cp' + p.cp);
};
for (const target of [10, 11, 12]) {
  const before = run(false, target), after = run(true, target), fresh = after.filter(x => !before.includes(x));
  console.log('target ' + target + ': released ' + before.length + ' -> ' + after.length + '; newly released after favouriting the best Mew: ' + (fresh.join(', ') || 'none'));
}
