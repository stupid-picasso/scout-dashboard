#!/usr/bin/env node
/** test_keep_round4.js - round 4 keep gaps: event background kinds, unread collector forms, legendary best-two per normal/shadow, new form collectors. */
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

const FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal'];
const STUBS = {
  memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; },
  sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
  risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
  megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
  goodLeagues: () => [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0
};
let nextIdx = 1;
const mon = (name, ivs, o) => { const [a, d, s] = ivs; return { idx: nextIdx++, name, dex: m.resolveDexByName(name), form: '', ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100, cp: 500, shadowPurified: '0', great: { rankPct: 50 }, ...o }; };
const kctx = (roster, state, stubs, mech) => { const ctx = make(FNS, { ...STUBS, roster, ...stubs }, { cutTarget: 300, ...state }, mech); return { ctx, c: ctx.keepContext(roster) }; };


const hardOf = (ctx, c, p) => ctx.keepFull(p, c).hard, allOf = (ctx, c, p) => ctx.keepFull(p, c).all;
const isCollect = x => /^Only copy of this form/.test(x);


(function b1() {
  const pk = [mon('Pikachu', [9, 9, 9], { background: true, backgroundKind: 'Go Fest 2023' }), mon('Pikachu', [5, 5, 5], { background: true, backgroundKind: 'Worlds 2024' }), mon('Pikachu', [2, 2, 2], { background: true, backgroundKind: 'Worlds 2024' }), mon('Pikachu', [1, 1, 1], { background: true })];
  const k = kctx(pk);
  check('B1 each first copy of a background kind is hard; later same-kind copies soft', pk.map(p => [k.ctx.keepFull(p, k.c).hard.indexOf('Event background') >= 0, k.ctx.keepFull(p, k.c).soft.indexOf('Event background, extra copy') >= 0]), [[true, false], [true, false], [false, true], [false, true]]);
})();

(function b2() {
  const un = [0, 1, 2].map(() => mon('Unown', [5, 5, 5], { form: '' }));
  const k = kctx(un);
  check('B2 three Unown with no form: every copy has a hard keep reason', un.map(p => [k.ctx.keepReasons(p, k.c).length > 0, hardOf(k.ctx, k.c, p).some(x => /^Form not read/.test(x))]), [[true, true], [true, true], [true, true]]);
  const three = [0, 1, 2].map(i => mon('Unown', [15 - i, 14, 14], { form: '' }));
  const k2 = kctx(three);
  check('B2 spare-copy verdict never leaves an unread collector copy without a reason', three.map(p => k2.ctx.keepFull(p, k2.c).hard.length > 0), [true, true, true]);
})();

(function b3() {
  const mt = [mon('Mewtwo', [15, 15, 15]), mon('Mewtwo', [14, 14, 14], { shadow: true, shadowPurified: '1' }), mon('Mewtwo', [13, 13, 13])];
  const k = kctx(mt);
  check('B3 normal 15 + shadow 14 + normal 13: all three are a best-two Legendary', mt.map(p => hardOf(k.ctx, k.c, p).some(x => /^Legendary, one of your best two/.test(x))), [true, true, true]);
  const mt2 = [mon('Mewtwo', [15, 15, 15]), mon('Mewtwo', [14, 14, 14]), mon('Mewtwo', [13, 13, 13])];
  const k2 = kctx(mt2);
  check('B3 three normal copies: third is not a best-two', mt2.map(p => hardOf(k2.ctx, k2.c, p).some(x => /^Legendary, one of your best two/.test(x))), [true, true, false]);
})();

(function b4() {
  const { ctx } = kctx([]);
  const fc = ctx.keepRules().formCollectors;
  check('B4 added collectors present', [421, 550, 710, 711, 774, 854, 855, 931, 978].map(d => fc.indexOf(d) >= 0), Array(9).fill(true));
  const ts = [mon('Tatsugiri', [5, 5, 5], { form: 'Curly' }), mon('Tatsugiri', [5, 5, 5], { form: 'Droopy' })];
  const k = kctx(ts);
  check('B4 each Tatsugiri form is a sole copy', ts.map(p => hardOf(k.ctx, k.c, p).some(isCollect)), [true, true]);
})();

if (failures.length) { console.log('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('OK ' + pass + ' checks passed');
