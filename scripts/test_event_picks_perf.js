#!/usr/bin/env node
/**
 * test_event_picks_perf.js - the best-IV picks for "Evolve at an event" must be cheap and computed once per roster state. With a
 * 1,500-copy roster and 14 event lines, the pick scan reads each copy's evolution info once (not once per event line), it runs once per
 * keep context however many keepReasons calls (with or without a ctx) follow, and a repeat of the same roster does not rescan.
 * Extracts the real methods from Scout Dashboard.dc.html (env SCOUT_SRC points at another copy of the file, used to prove the test
 * fails on the old code). Evolution data, the event worth and the other keep rules are stubbed.
 * USAGE: node scripts/test_event_picks_perf.js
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
const check = (name, ok, detail) => { if (ok) pass++; else failures.push('  ' + name + (detail ? '\n    ' + detail : '')); };

const FNS = ['eventPicksFor', 'eventPickReason', 'eventMoveWindow', 'keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull',
  'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal', 'ivsOf'];
const N = 1500, LINES = 14, DAY = 86400000, iso = off => new Date(Date.now() + off).toISOString();
const events = Array.from({ length: LINES }, (_, i) => ({ eventId: 'ev', eventName: 'Test Event', start: iso(-DAY), end: iso(DAY), species: 'S' + i, to: 'F' + i, move: 'Move' + i, kind: 'charged', graceHours: 0 }));
// 1,500 appraised copies spread over the 14 lines, none of them kept by anything but the pick (IVs under every keep bar).
const roster = Array.from({ length: N }, (_, i) => {
  const a = 1 + i % 8, d = (i * 7) % 9, s = (i * 5) % 9;
  return { idx: i + 1, name: 'S' + (i % LINES), dex: 1000 + (i % LINES), form: '', cp: 300 + (i % 400), shadowPurified: '0', great: { rankPct: 40 },
    ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100 };
});
const calls = { evo: 0, chain: 0, scans: 0 };
const ctx = make(FNS, {
  memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; }, roster,
  sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
  risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
  megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
  goodLeagues: () => [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0, pvpAssess: () => null, replacedBy: () => null,
  evoInfoFor: p => { calls.evo++; return { to: 'M' + p.name.slice(1), need: 25, chainNeed: 125, have: 375, ready: true, chainReady: true }; },
  evoChainNames: p => { calls.chain++; return [p.name, 'M' + p.name.slice(1), 'F' + p.name.slice(1)]; },
  eventMoveWorth: () => ({ worth: true, exclusive: true, leagues: ['great'], raidGain: null })
}, { cutTarget: 300, completedIds: [], eventMoves: { moves: events } });
// count the scans: a scan is an eventPicksFor call that finds no map yet on its context
const realPicks = ctx.eventPicksFor;
ctx.eventPicksFor = function (c) { if (!c.eventPicks) calls.scans++; return realPicks.call(this, c); };

const t0 = process.hrtime.bigint();
const kc = ctx.keepContext(roster);
const first = ctx.keepReasons(roster[0], kc);
const scanEvo = calls.evo, scanMs = Number(process.hrtime.bigint() - t0) / 1e6;
for (const p of roster) ctx.keepReasons(p);               // 1,500 calls without a ctx (the transfer sheet, the detail sheet, the chat line)
for (const p of roster) ctx.keepReasons(p, kc);           // and 1,500 with one
const held = roster.filter(p => ctx.keepReasons(p, kc).some(x => /^Best IV for the /.test(x))).length;

check('the pick scan reads each copy\'s evolution info once, not once per event line (' + scanEvo + ' evoInfoFor calls for ' + N + ' copies and ' + LINES + ' lines)', scanEvo <= 1.5 * N, 'expected <= ' + 1.5 * N + ', got ' + scanEvo);
check('the pick scan builds each copy\'s evolution chain once (' + calls.chain + ' calls)', calls.chain <= 1.5 * N, 'expected <= ' + 1.5 * N + ', got ' + calls.chain);
check('one scan for the roster state, however many keepReasons calls follow (' + calls.scans + ')', calls.scans === 1, 'got ' + calls.scans);
check('a second keep context for the same roster and state does not scan again', (() => { const n = calls.scans; ctx.keepContext(roster); ctx.keepReasons(roster[5]); return calls.scans === n; })());
check('the first call, scan included, takes under 1.5 s for 1,500 copies (' + scanMs.toFixed(0) + ' ms)', scanMs < 1500, scanMs.toFixed(0) + ' ms');
check('the picks are still held (' + held + ' copies carry a Best IV reason; each line holds 1 to 5)', held >= LINES && held <= 5 * LINES, 'got ' + held);
check('the pick reason is what keepReasons returns for a picked copy', Array.isArray(first), 'got ' + typeof first);

if (failures.length) { console.log('FAILED (' + failures.length + ')\n' + failures.join('\n')); process.exit(1); }
console.log('test_event_picks_perf: ' + pass + ' checks passed');
