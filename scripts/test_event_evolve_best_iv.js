#!/usr/bin/env node
/**
 * test_event_evolve_best_iv.js - "Evolve at an event": when an event move is worth it, the best-IV copies of the line are offered (and
 * held against transfer) even when nothing else keeps them. Extracts the real methods from Scout Dashboard.dc.html (env SCOUT_SRC
 * points at another copy of the file, used to prove the test fails on the old code). eventMoveWorth and the evolution data are stubbed.
 * USAGE: node scripts/test_event_evolve_best_iv.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');

const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();

function body(sig) {
  const i = SRC.indexOf(sig);
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state) {
  const ctx = { mechanics: m, state, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) return;   // a method the old code does not have
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
let pass = 0;
const failures = [];
const check = (name, actual, expected) => { const a = JSON.stringify(actual), e = JSON.stringify(expected); if (a === e) pass++; else failures.push('  ' + name + '\n    expected: ' + e + '\n    actual:   ' + a); };

const FNS = ['eventEvolveOppsCompute', 'eventMoveWindow', 'eventPicksFor', 'eventPickReason', 'keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull',
  'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal', 'ivsOf'];
const STUBS = {
  memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; },
  sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
  risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
  megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
  goodLeagues: () => [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0,
  pvpAssess: () => null, replacedBy: () => null, evoChainNames: () => ['Pawniard', 'Bisharp', 'Kingambit']
};
let nextIdx = 1;
const mon = (ivs, o) => {
  const base = { idx: nextIdx++, name: 'Pawniard', dex: 624, form: '', cp: 600, shadowPurified: '0', great: { rankPct: 50 } };
  if (!ivs) return { ...base, ...o };
  const [a, d, s] = ivs;
  return { ...base, ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100, ...o };
};
const iso = off => new Date(Date.now() + off).toISOString();
const DAY = 86400000;
const EVENT = { eventId: 'ev1', eventName: 'Test Event', start: iso(2 * DAY), end: iso(3 * DAY), species: 'Pawniard', to: 'Kingambit', move: 'Kowtow Cleave', kind: 'charged', graceHours: 0 };

// candy = candy in the shared pool; each copy costs 25 (Bisharp) + 100 (Kingambit) = 125 for the chain.
function run(roster, { candy = 375, worth = true, completed = [] } = {}) {
  const ctx = make(FNS, {
    ...STUBS, roster,
    evoInfoFor: () => ({ to: 'Bisharp', need: 25, chainNeed: 125, have: candy, ready: candy >= 125, chainReady: candy >= 125 }),
    eventMoveWorth: () => ({ worth, exclusive: true, leagues: worth ? ['great'] : [], raidGain: null })
  }, { cutTarget: 300, completedIds: completed, eventMoves: { moves: [EVENT] } });
  const opps = ctx.eventEvolveOppsCompute(roster);
  const kc = ctx.keepContext(roster);
  return { ctx, opps, ids: opps.map(o => o.p.idx).sort((a, b) => a - b), reasons: p => ctx.keepReasons(p, kc), why: idx => (opps.find(o => o.p.idx === idx) || {}).why };
}

const fav1 = mon([5, 5, 5], { favorite: true }), fav2 = mon([3, 4, 5], { favorite: true });
// Every non-kept copy is under the 90% keep bar; the unappraised ones are kept by the keep check ("IVs not measured yet").
const A = mon([15, 13, 12]), B = mon([15, 12, 12]), E = mon([15, 3, 3]), D = mon([14, 15, 10]), G = mon([13, 15, 11]), H = mon([10, 10, 10]), L = mon([2, 2, 2]);
const U1 = mon(null), U2 = mon(null), est = mon([15, 15, 15], { ivMeasured: false });
const roster = [fav1, fav2, D, G, H, L, U1, B, E, U2, A, mon([8, 8, 8]), est, mon([1, 1, 1])];
const KEPT = [fav1.idx, fav2.idx, U1.idx, U2.idx, est.idx];

// 1. Candy for 3: the three best Attack-first copies are offered besides the kept ones; unappraised ones are never picks.
let r = run(roster);
check('kept copies are still listed', KEPT.every(i => r.ids.includes(i)), true);
check('the top 3 by Attack IV, then IV total: A (15/13/12), B (15/12/12), E (15/3/3)', [A.idx, B.idx, E.idx].every(i => r.ids.includes(i)), true);
check('a higher-total copy with a lower Attack IV (D 14/15/10) is not picked ahead of E', [D.idx, G.idx, H.idx, L.idx].some(i => r.ids.includes(i)), false);
check('exactly the 5 kept + 3 picks are offered', r.ids.length, 8);
check('only the 3 non-kept copies are best-IV picks (unappraised ones are kept rows, not picks)', r.opps.filter(o => o.bestIv).map(o => o.p.idx).sort((a, b) => a - b), [A.idx, B.idx, E.idx].sort((a, b) => a - b));
check('a pick says why, and how many copies still need an appraisal', r.why(A.idx), 'Best IV for the Kowtow Cleave evolve (3 not appraised, appraise first)');
check('a kept copy keeps its own reason', [r.why(fav1.idx), r.why(U1.idx)], ['Favourite', 'IVs not measured yet']);
check('a pick is not offered for transfer (it has a keep reason)', [A, B, E].map(p => r.reasons(p)[0]), Array(3).fill('Best IV for the Kowtow Cleave evolve'));
check('a copy that is neither kept nor picked is still free to transfer', [D, G, H, L].every(p => r.reasons(p).length === 0), true);

// 2. Count bounds: always at least 1, at most 5.
r = run(roster, { candy: 0 });
check('no candy at all: still one pick, the best one', r.opps.filter(o => o.bestIv).map(o => o.p.idx), [A.idx]);
r = run(roster, { candy: 5000 });
check('plenty of candy: at most 5 picks', r.opps.filter(o => o.bestIv).length, 5);

// 3. An event move that is not worth it changes nothing.
r = run(roster, { worth: false });
check('no worth: only the kept copies are listed', r.ids, KEPT.slice().sort((a, b) => a - b));
check('no worth: the would-be pick keeps no reason', r.reasons(A).length, 0);

// 4. A finished copy is not picked.
r = run(roster, { completed: [A.idx] });
check('a completed copy is skipped and the next best takes its place', [A.idx, B.idx, E.idx, D.idx].map(i => r.ids.includes(i)), [false, true, true, true]);

if (failures.length) { console.log('FAILED (' + failures.length + ')\n' + failures.join('\n')); process.exit(1); }
console.log('test_event_evolve_best_iv: ' + pass + ' checks passed');
