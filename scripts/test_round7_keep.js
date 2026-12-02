#!/usr/bin/env node
/** test_round7_keep.js - round 7 keep / transfer gaps: lucky trade list vs keep check, measured same-kind winners for dominated duplicates, top-three raid attackers, form spelling groups, purified copies and the Legendary best two, new form collectors. */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.R7_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
function body(sig) {
  const i = SRC.indexOf(sig), open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state, mech) {
  const ctx = { mechanics: mech || m, state: state || {}, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
let pass = 0; const failures = [];
function check(name, actual, expected) { const a = JSON.stringify(actual), e = JSON.stringify(expected); if (a === e) pass++; else failures.push('  ' + name + '\n    expected: ' + e + '\n    actual:   ' + a); }

const FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'leagueCopyBeats', 'leagueIndexOf', 'leagueListFor', 'leagueWinner', 'leagueBestFor', 'replacedBy', 'isShadow', 'isPurified', 'needsAppraisal', 'tradeAdvice', 'dominatedDuplicates'];
const STUBS = {
  memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; },
  sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
  risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
  megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
  goodLeagues: () => [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0,
  isPvpWorthy: () => false, ivFloorOf: p => Math.min(p.atkIV, p.defIV, p.staIV), ivsOf: p => [p.atkIV, p.defIV, p.staIV]
};
let nextIdx = 1;
const mon = (name, ivs, o) => { const [a, d, s] = ivs; return { idx: nextIdx++, name, dex: m.resolveDexByName(name), form: '', ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100, cp: 500, shadowPurified: '0', great: { rankPct: 50 }, ...o }; };
const kctx = (roster, state, stubs, mech) => { const ctx = make(FNS, { ...STUBS, roster, ...stubs }, { cutTarget: 300, ...state }, mech); return { ctx, c: ctx.keepContext(roster) }; };



const hardOf = (ctx, c, p) => ctx.keepFull(p, c).hard, allOf = (ctx, c, p) => ctx.keepFull(p, c).all;
const isP = p => !!p.purified;

(function r1() {
  const pur = mon('Snorlax', [3, 5, 6], { shadowPurified: '2', purified: true }), leg = mon('Mewtwo', [3, 5, 6]), gl = mon('Unown', [3, 5, 6], { form: 'B' });
  const cos = mon('Pikachu', [3, 4, 5], { costume: true }), nondo = mon('Zubat', [0, 0, 0]), plain = mon('Zubat', [1, 2, 3]);
  const roster = [pur, leg, gl, cos, nondo, plain];
  const k = kctx(roster, {}, { bestRank: () => 80, isPurified: isP });
  check('R1 lucky trade list leaves out hard-locked and kept copies', k.ctx.tradeAdvice().lucky.map(x => x.p.idx), [plain.idx]);
  // a B-tier league keep that isPvpWorthy (tier A only) misses
  const b = mon('Zubat', [3, 3, 3]);
  const k2 = kctx([b], {}, { bestRank: () => 80, tagKeepReason: () => 'Kept for a league slot' });
  check('R1 a kept league copy is not a lucky trade candidate', k2.ctx.tradeAdvice().lucky.length, 0);
})();

(function r2() {
  const p = mon('Machamp', [10, 12, 11], { great: { rankPct: 60 } });
  const q = mon('Machamp', [14, 14, 14], { ivMeasured: false, great: { rankPct: 95 } });
  const s = mon('Machamp', [14, 14, 14], { shadowPurified: '1', great: { rankPct: 95 } });
  const good = mon('Machamp', [14, 14, 14], { great: { rankPct: 95 } });
  const br = x => x.great.rankPct;
  const dl = a => a.map(d => [d.loser.idx, d.winner.idx]);
  check('R2 an unmeasured guess does not beat a measured copy (dupes)', dl(kctx([p, q], {}, { bestRank: br }).ctx.tradeAdvice().dupes), []);
  check('R2 a shadow does not demote a normal copy (dupes)', dl(kctx([p, s], {}, { bestRank: br }).ctx.tradeAdvice().dupes), []);
  check('R2 a measured normal copy still does (dupes)', dl(kctx([p, good], {}, { bestRank: br }).ctx.tradeAdvice().dupes), [[p.idx, good.idx]]);
  check('R2 the next measured same-kind winner is used when the best is a guess', dl(kctx([p, q, good], {}, { bestRank: br }).ctx.tradeAdvice().dupes), [[p.idx, good.idx]]);
  check('R2 unmeasured guess does not dominate', kctx([p, q], {}, {}).ctx.dominatedDuplicates([p, q]).length, 0);
  check('R2 shadow does not dominate a normal copy', kctx([p, s], {}, {}).ctx.dominatedDuplicates([p, s]).length, 0);
  check('R2 a measured normal copy dominates', kctx([p, good], {}, {}).ctx.dominatedDuplicates([p, good]).map(d => d.loser.idx), [p.idx]);
})();

(function r4() {
  const a = mon('Raichu', [1, 1, 1], { form: 'Alolan' }), b = mon('Raichu', [1, 1, 1], { form: 'Alola' });
  const k = kctx([a, b], {}, {});
  check('R4 Alolan and Alola are one keep group', k.ctx.keepKey(a), k.ctx.keepKey(b));
  const mk = (f, iv) => mon('Machamp', iv, { form: f });
  const n = mk('', [14, 15, 15]), n2 = mk('Normal', [1, 1, 1]);
  check('R4 Normal and no form are one keep group', kctx([n, n2], {}, {}).ctx.keepKey(n), kctx([n, n2], {}, {}).ctx.keepKey(n2));
  check('R4 Normal and no form share a dupes group', kctx([n, n2], {}, { bestRank: x => x.ivAvg }).ctx.tradeAdvice().dupes.length, 1);
  const x = mon('Machamp', [14, 15, 15], { great: { rankPct: 90 } }), y = mon('Machamp', [1, 1, 1], { form: 'Normal', great: { rankPct: 10 } });
  check('R4 Normal and no form share a dominated group', kctx([x, y], {}, {}).ctx.dominatedDuplicates([x, y]).length, 1);
})();

(function r5() {
  const p1 = mon('Mewtwo', [15, 15, 14], { shadowPurified: '2', purified: true }), p2 = mon('Mewtwo', [12, 12, 12], { shadowPurified: '2', purified: true });
  const n1 = mon('Mewtwo', [10, 10, 10]), n2 = mon('Mewtwo', [9, 9, 9]);
  const k = kctx([p1, p2, n1, n2], {}, { isPurified: isP });
  check('R5 a non-best purified copy takes no best-two slot; the 9/9/9 normal keeps its place', [p1, p2, n1, n2].map(q => allOf(k.ctx, k.c, q).some(x => /^Legendary, one of your best two/.test(x))), [true, false, true, true]);
  check('R5 the best purified copy stays a hard lock', hardOf(k.ctx, k.c, p1).includes('Purified'), true);
})();

(function r6() {
  const fc = kctx([]).ctx.keepRules().formCollectors;
  check('R6 Eiscue and Palafin (different stats per form) are collectors', [875, 964].map(d => fc.indexOf(d) >= 0), [true, true]);
  [875, 964].forEach(d => {
    const rows = Object.keys(m.BASE_STATS_BY_FORM).filter(x => x.indexOf(d + '_') === 0).map(x => m.BASE_STATS_BY_FORM[x].join());
    check('R6 data has 2+ distinct stat lines for ' + d, new Set(rows).size >= 2, true);
  });
  check('R6 species whose forms share one stat line, and gender forms, are not added', [849, 925, 982, 877, 1012, 1013, 902, 916, 678, 668].map(d => fc.indexOf(d) >= 0), Array(10).fill(false));
})();

if (failures.length) { console.log('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('OK ' + pass + ' checks passed');
