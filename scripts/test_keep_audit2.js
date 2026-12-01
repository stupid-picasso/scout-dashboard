#!/usr/bin/env node
/**
 * test_keep_audit2.js - re-audit fixes K1-K5 for the keep check in Scout Dashboard.dc.html (real methods extracted from the source).
 * K1 costume / background copies are bounded, K2 keepKey without a dex, K3 form collectors, K4 100% exemption, K5 stale tier note shown.
 * USAGE: node scripts/test_keep_audit2.js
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

(function k1CostumeBounded() {
  const roster = Array.from({ length: 10 }, () => mon('Pikachu', [1, 1, 1], { costume: true }));
  const { ctx, c } = kctx(roster, { cutTarget: 3 });
  const fl = ctx.floatCut(c);
  check('K1 10 costume 1/1/1 Pikachu over a target of 3: 7 go, target reached', [fl.overBy, fl.taken], [7, 7]);
  check('K1 the first copy of the kind stays hard, the rest are soft', [ctx.keepFull(roster[0], c).hard, ctx.keepFull(roster[1], c).soft], [['Costume'], ['Costume, extra copy']]);
  const mix = [mon('Pikachu', [1, 1, 1], { costume: true }), mon('Pikachu', [14, 14, 14], { costume: true }), mon('Pikachu', [2, 2, 2], { costume: true }), mon('Pikachu', [2, 2, 2], { background: true }), mon('Pikachu', [2, 2, 2], { costume: true, form: 'Flying' })];
  const k = kctx(mix);
  check('K1 hard locks: weak costume copies none, best costume, background and other-form costume one each', mix.map(p => k.ctx.keepFull(p, k.c).hard.length), [0, 1, 0, 1, 1]);
  check('K1 weaker costume copies are soft', [mix[0], mix[2]].map(p => k.ctx.keepFull(p, k.c).soft.length), [1, 1]);
  const ub = [1, 2, 3].map(i => mon('Nihilego', [i, i, i]));
  const u = kctx(ub);
  check('K1 the best two Ultra Beasts stay hard, the weakest third is soft (round 3: no unlimited lock)', ub.map(p => u.ctx.keepFull(p, u.c).hard), [[], ['Ultra Beast'], ['Ultra Beast']]);
})();

(function k2KeepKeyNoDex() {
  const { ctx } = kctx([]);
  const a = { name: 'Zzzmon', dex: null, form: '' }, b = { name: 'Qqqmon', form: '' }, a2 = { name: 'ZZZmon', dex: undefined, form: 'Normal' };
  check('K2 unknown species get their own keys', [ctx.keepKey(a) !== ctx.keepKey(b), ctx.keepKey(a) === ctx.keepKey(a2), ctx.keepKey(a)], [true, true, 'zzzmon_']);
  check('K2 a known dex is unchanged', ctx.keepKey({ dex: 25, form: 'Normal' }), '25_');
  const roster = [mon('Zzzmon', [5, 5, 5], { dex: null }), mon('Qqqmon', [5, 5, 5], { dex: null })];
  const k = kctx(roster);
  check('K2 two unknown species are two groups', Object.keys(k.c.groups).sort(), ['qqqmon_', 'zzzmon_']);
})();

(function k3FormCollectors() {
  const { ctx } = kctx([]);
  const fc = ctx.keepRules().formCollectors;
  check('K3 new collectors present', [664, 665, 676, 741, 413, 586].map(d => fc.indexOf(d) >= 0), [true, true, true, true, true, true]);
  check('K3 Alcremie (one form in the data) is not added, Unown stays', [fc.indexOf(869) < 0, fc.indexOf(201) >= 0], [true, true]);
  const roster = [mon('Furfrou', [5, 5, 5], { form: 'Heart' }), mon('Furfrou', [5, 5, 5], { form: 'Star' }), mon('Furfrou', [4, 4, 4], { form: 'Star' })];
  const k = kctx(roster);
  check('K3 a sole Furfrou form is kept, the best copy of a duplicate form is kept and the other is not (round 3)', roster.map(p => k.ctx.keepFull(p, k.c).hard.some(x => /^Only copy of this form/.test(x))), [true, true, false]);
})();

(function k4HundoExemption() {
  const mk = (a, d, s, o) => mon('Rattata', [a, d, s], o);
  const roster = [mk(15, 15, 15), mk(10, 10, 10), mk(9, 9, 9), mk(8, 8, 8)];
  roster[0].ivAvg = 99.2;   // a rounded / stale average must not hide a measured 15/15/15
  const { ctx, c } = kctx(roster);
  check('K4 measured 15/15/15 with a stale average is never a spare', ctx.extraCopyOf(roster[0], c), null);
  const unk = [mk(15, 14, 15), mk(10, 10, 10), mk(9, 9, 9), mk(8, 8, 8)];
  unk[0].ivAvg = 100;   // not 15/15/15 by the IVs: the IVs win, so it can be a spare
  const u = kctx(unk);
  check('K4 a 14/15/15 whose average reads 100 is counted in the pool (n=4), IVs win over the average', (u.ctx.extraCopyOf(unk[1], u.c) || {}).n, 4);
  const noIv = [{ ...mk(1, 1, 1), atkIV: null, defIV: null, staIV: null, ivAvg: 99.95 }, mk(10, 10, 10), mk(9, 9, 9), mk(8, 8, 8)];
  const n = kctx(noIv);
  check('K4 with no IVs known, an average of 99.9+ is exempt', n.ctx.extraCopyOf(noIv[0], n.c), null);
})();

(function k5TierNote() {
  const p = mon('Rattata', [5, 5, 5]);
  const notes = mech => { const { ctx, c } = kctx([p], {}, {}, mech); return ctx.keepFull(p, c).notes; };
  const st = o => ({ asOf: m.PVP_TIER_ASOF, checkedOn: m.TIER_CHECKED_ON, ageAsOf: 1, ageChecked: 1, missing: false, stale: false, ...o });
  check('K5 tierDataStatus says fresh: no note even with an old PVP_TIER_ASOF value', notes({ ...m, PVP_TIER_ASOF: '2020-01-01', tierDataStatus: () => st({ asOf: '2020-01-01' }) }), []);
  const stale = notes({ ...m, tierDataStatus: () => st({ stale: true, ageAsOf: 40, ageChecked: 3 }) });
  check('K5 tierDataStatus says stale: one note naming the age', [stale.length, /40 days/.test(stale[0] || '')], [1, true]);
  check('K5 a missing date is a note too', notes({ ...m, tierDataStatus: () => st({ stale: true, missing: true, checkedOn: null }) }).length, 1);
  check('K5 the Keeper review and Transfer screens render the note once', [/>\{\{ krNote \}\}</g, />\{\{ bulkNote \}\}</g].map(re => (SRC.match(re) || []).length), [1, 1]);
  check('K5 both screens fill it from tierStaleNote', ['krNote: this.tierStaleNote(', 'bulkNote: this.tierStaleNote('].map(s => SRC.indexOf(s) > 0), [true, true]);
})();

if (failures.length) { console.error('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('test_keep_audit2: ' + pass + ' checks passed');
