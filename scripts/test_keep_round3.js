#!/usr/bin/env node
/** test_keep_round3.js - third keep audit: A1 form collectors, A2 spare copies per kind, A3 Ultra Beast / purified bounded locks, A4 form key normalised. */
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

(function a1() {
  const un = [mon('Unown', [5, 5, 5], { form: 'A' }), mon('Unown', [9, 9, 9], { form: 'A' }), mon('Unown', [3, 3, 3], { form: 'B' })];
  let k = kctx(un);
  check('A1 two Unown A: only the best copy is a collector keep', un.map(p => allOf(k.ctx, k.c, p).some(isCollect)), [false, true, true]);
  const viv = [mon('Vivillon', [4, 4, 4], { form: 'Polar' }), mon('Vivillon', [4, 4, 4], { form: 'Polar' })];
  k = kctx(viv);
  check('A1 two equal Vivillon Polar: exactly one kept as the collector copy', viv.filter(p => allOf(k.ctx, k.c, p).some(isCollect)).length, 1);
  check('A1 the extra copy is not a hard lock', hardOf(k.ctx, k.c, viv[1]).length + hardOf(k.ctx, k.c, viv[0]).length, 1);
})();

(function a2() {
  const d = [mon('Dragonite', [15, 14, 14]), mon('Dragonite', [14, 14, 14]), mon('Dragonite', [5, 5, 5], { shadowPurified: '1' })];
  const sh = d[2]; sh.shadow = true;
  const two = [d[0], d[1]];
  let k = kctx(two);
  const base = allOf(k.ctx, k.c, two[1]).filter(x => /^IV /.test(x));
  check('A2 two normal copies alone keep their IV reason', base.length, 1);
  k = kctx(d);
  check('A2 2 normal + 1 shadow: the normal copies keep their IV reasons', [d[0], d[1]].map(p => allOf(k.ctx, k.c, p).some(x => /^IV /.test(x))), [true, true]);
  check('A2 no spare-copy verdict for the normal pair', [d[0], d[1]].map(p => k.ctx.extraCopyOf(p, k.c)), [null, null]);
  const three = [mon('Dragonite', [15, 15, 14]), mon('Dragonite', [15, 14, 14]), mon('Dragonite', [14, 14, 14])];
  k = kctx(three);
  check('A2 three normal copies still get the spare-copy rule', three.map(p => !!k.ctx.extraCopyOf(p, k.c)), [false, true, true]);
})();

(function a3() {
  const ub = Array.from({ length: 6 }, () => mon('Nihilego', [1, 1, 1]));
  const { ctx, c } = kctx(ub, { cutTarget: 2 });
  check('A3 Nihilego first two hard, later soft', ub.map(p => [hardOf(ctx, c, p).length, ctx.keepFull(p, c).soft]), [[1, []], [1, []], [0, ['Ultra Beast, extra copy']], [0, ['Ultra Beast, extra copy']], [0, ['Ultra Beast, extra copy']], [0, ['Ultra Beast, extra copy']]]);
  const fl = ctx.floatCut(c);
  check('A3 6 Nihilego at target 2: 4 go, target reached', [fl.overBy, fl.taken], [4, 4]);
  check('A3 label is soft only', [ctx.isSoftKeep('Ultra Beast, extra copy'), ctx.isSoftKeep('Purified, extra copy'), ctx.isSoftKeep('Ultra Beast'), ctx.isSoftKeep('Purified')], [true, true, false, false]);
  const lk = [mon('Nihilego', [1, 1, 1], { lucky: true }), mon('Nihilego', [9, 9, 9]), mon('Nihilego', [8, 8, 8]), mon('Nihilego', [2, 2, 2])];
  const k = kctx(lk);
  check('A3 lucky copies do not count toward the best two', lk.map(p => k.ctx.keepFull(p, k.c).soft.indexOf('Ultra Beast, extra copy') >= 0), [false, false, false, true]);
  const pu = [mon('Rattata', [14, 14, 14], { shadowPurified: '2' }), mon('Rattata', [12, 12, 12], { shadowPurified: '2' }), mon('Rattata', [11, 11, 11], { shadowPurified: '2' }), mon('Rattata', [3, 3, 3], { shadowPurified: '2' })];
  const kp = kctx(pu);
  check('A3 purified: best hard, later >=60% soft extra, low IV soft low-IV', pu.map(p => { const f = kp.ctx.keepFull(p, kp.c); return [f.hard.indexOf('Purified') >= 0, f.soft.filter(x => /^Purified/.test(x))]; }),
    [[true, []], [false, ['Purified, extra copy']], [false, ['Purified, extra copy']], [false, ['Purified with low IVs']]]);
  const kt = kctx(pu, { cutTarget: 1 });
  check('A3 3 purified + 1 low at target 1: 3 released', [kt.ctx.floatCut(kt.c).overBy, kt.ctx.floatCut(kt.c).taken], [3, 3]);
})();

(function a4() {
  const { ctx } = kctx([]);
  check('A4 case and spaces in a form do not change the key', [ctx.keepKey({ dex: 201, form: ' a ' }) === ctx.keepKey({ dex: 201, form: 'A' }), ctx.keepKey({ dex: 19, form: 'Alolan' }) === ctx.keepKey({ dex: 19, form: ' alolan' })], [true, true]);
  check('A4 Normal still maps to the plain key', [ctx.keepKey({ dex: 25, form: ' NORMAL ' }), ctx.keepKey({ dex: 25, form: '' })], ['25_', '25_']);
  const roster = [mon('Unown', [5, 5, 5], { form: 'A' }), mon('Unown', [6, 6, 6], { form: 'a' }), mon('Unown', [7, 7, 7], { form: 'B' })];
  const k = kctx(roster);
  check('A4 Unown A and a share a group, B separate', Object.values(k.c.groups).map(g => g.length).sort(), [1, 2]);
  check('A4 displayed form text is untouched', roster[1].form, 'a');
})();

if (failures.length) { console.log('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('OK ' + pass + ' checks passed');
