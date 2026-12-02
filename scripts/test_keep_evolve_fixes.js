#!/usr/bin/env node
/**
 * test_keep_evolve_fixes.js - tests for the keep check (keepFull, extraCopyOf, floatCut, keeperCandidates, the in-game protect string)
 * and the evolve logic (evoRecordFor, evoPickOf, evoInfoFor, evolveQueue, evolveValueOf, buildOptimizePlan) in Scout Dashboard.dc.html.
 * Like test_roster_logic.js it extracts the real method source from the shipped file, so a change to the app is what is tested.
 * USAGE: node scripts/test_keep_evolve_fixes.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');

const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();

function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
// Binds the named real methods onto ctx; `stubs` fills in everything they call that the test does not exercise.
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

let pass = 0;
const failures = [];
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) pass++; else failures.push('  ' + name + '\n    expected: ' + e + '\n    actual:   ' + a);
}

// ---- KEEP -----------------------------------------------------------------------------------------------------
const KEEP_FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal'];
const KEEP_STUBS = {
  memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; },
  sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
  risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
  megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
  goodLeagues: () => [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0
};
let nextIdx = 1;
const mon = (name, ivs, o) => {
  const [a, d, s] = ivs;
  return { idx: nextIdx++, name, dex: m.resolveDexByName(name), form: '', ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100, cp: 500, shadowPurified: '0', great: { rankPct: 50 }, ...o };
};
const keepCtx = (roster, state, stubs, mech) => {
  const ctx = make(KEEP_FNS, { ...KEEP_STUBS, roster, ...stubs }, { cutTarget: 300, ...state }, mech);
  return { ctx, c: ctx.keepContext(roster) };
};
const hard = (ctx, c, p) => ctx.keepFull(p, c).hard;

(function k1HundoClassIvIsAHardKeep() {
  const roster = [1, 2, 3].map(() => mon('Gyarados', [15, 15, 15], { shadowPurified: '1' }));
  const { ctx, c } = keepCtx(roster);
  check('K1 all three 15/15/15 shadow Gyarados keep', roster.map(p => ctx.keepReasons(p, c).length > 0), [true, true, true]);
  check('K1 none is a spare copy', roster.map(p => ctx.extraCopyOf(p, c)), [null, null, null]);
  check('K1 the reason is the soft IV 100% keep', ctx.keepFull(roster[2], c).soft.slice(0, 1), ['IV 100%']);
  const r97 = [mon('Rattata', [15, 15, 14]), mon('Rattata', [15, 15, 13]), mon('Rattata', [15, 14, 13])];
  const k = keepCtx(r97);
  check('K1 97-99% copies are still spares of a three-copy group', r97.map(p => !!k.ctx.extraCopyOf(p, k.c)), [false, true, true]);
})();

(function k2CostumeBackgroundUltraBeast() {
  const roster = [mon('Nihilego', [3, 3, 3]), mon('Nihilego', [2, 2, 2]), mon('Nihilego', [1, 1, 1]), mon('Rattata', [2, 2, 2], { costume: true }), mon('Rattata', [2, 2, 2], { background: true }), mon('Rattata', [2, 2, 2])];
  const { ctx, c } = keepCtx(roster);
  check('K2 the best two Ultra Beasts are hard keeps, the third is not (round 3)', roster.slice(0, 3).map(p => hard(ctx, c, p)), [['Ultra Beast'], ['Ultra Beast'], []]);
  check('K2 costume and event background are hard keeps', [hard(ctx, c, roster[3]), hard(ctx, c, roster[4]), hard(ctx, c, roster[5])], [['Costume'], ['Event background'], []]);
  const str = (SRC.match(/const protectText = '([^']*)'/) || [])[1].split(',');
  check('K2 the protect string names ultrabeast, costume and background', ['ultrabeast', 'costume', 'background'].map(t => str.indexOf(t) >= 0), [true, true, true]);
  const kc = make([...KEEP_FNS, 'keeperCandidates'], { ...KEEP_STUBS, roster: [mon('Nihilego', [14, 14, 14]), mon('Mewtwo', [14, 14, 14])] }, { cutTarget: 300 });
  check('K2 keeperCandidates does not treat an Ultra Beast as covered (a Legendary still is)', kc.keeperCandidates().map(p => p.name), ['Nihilego']);
})();

(function k3NormalFormIsOneGroup() {
  const roster = [mon('Rattata', [12, 12, 12]), mon('Rattata', [10, 10, 10], { form: 'Normal' }), mon('Rattata', [8, 8, 8])];
  const { ctx, c } = keepCtx(roster);
  check('K3 "" and "Normal" are one group', Object.values(c.groups).map(g => g.length), [3]);
  check('K3 so the weaker two are spare copies of a three-copy group', roster.map(p => !!ctx.extraCopyOf(p, c)), [false, true, true]);
})();

(function k4IvNinetyBandOutranksOtherSoftKeeps() {
  const roster = [mon('Rattata', [15, 15, 15]), mon('Rattata', [15, 14, 13]), mon('Rattata', [10, 8, 8], { rival: true })];
  for (let i = 0; i < 39; i++) roster.push(mon('Rattata', [3 + (i % 8), 5, 5]));
  const { ctx, c } = keepCtx(roster, { cutTarget: 5 }, { leagueBestFor: p => (p.rival ? ['Best Great League copy', 'Best Ultra League copy', 'Best Little Cup copy'] : []) });
  const fl = ctx.floatCut(c);
  check('K4 42 Rattata over a target of 5: 37 go', [roster.length, fl.taken], [42, 37]);
  check('K4 the 100% copy and the 95% copy are not cut', [fl.set.has(roster[0].idx), fl.set.has(roster[1].idx)], [false, false]);
  check('K4 the league-best rival is kept too', fl.set.has(roster[2].idx), false);
})();

(function k5LockedCopiesDoNotCountForBestTwo() {
  const roster = [mon('Mewtwo', [15, 15, 14], { lucky: true }), mon('Mewtwo', [15, 14, 14], { shiny: true }), mon('Mewtwo', [12, 12, 12]), mon('Mewtwo', [10, 10, 10]), mon('Mewtwo', [5, 5, 5])];
  const { ctx, c } = keepCtx(roster);
  const best2 = p => ctx.keepFull(p, c).hard.some(x => /best two/.test(x));
  check('K5 the two best unlocked Mewtwo are the best two; the third is not', roster.slice(2).map(best2), [true, true, false]);
})();

(function k6PurifiedLowIvIsSoft() {
  const roster = [mon('Rattata', [3, 3, 3], { shadowPurified: '2' }), mon('Rattata', [2, 2, 2], { shadowPurified: '2' }), mon('Pidgey', [2, 2, 2], { shadowPurified: '2' }), mon('Rattata', [12, 12, 12], { shadowPurified: '2' })];
  const { ctx, c } = keepCtx(roster);
  const r = roster.map(p => [ctx.keepFull(p, c).hard, ctx.keepFull(p, c).soft]);
  check('K6 the best purified copy of its kind is hard, a weaker low-IV one is soft', [r[3], r[0], r[1]], [[['Purified'], []], [[], ['Purified with low IVs']], [[], ['Purified with low IVs']]]);
  check('K6 a lone low-IV purified Pidgey is the best of its kind: hard', r[2], [['Purified'], []]);
})();

(function k7FormCollectorSoleCopy() {
  const roster = [mon('Unown', [5, 5, 5], { form: 'A' }), mon('Unown', [5, 5, 5], { form: 'B' }), mon('Unown', [4, 4, 4], { form: 'B' }), mon('Rattata', [5, 5, 5])];
  const { ctx, c } = keepCtx(roster);
  const only = p => hard(ctx, c, p).some(x => /^Only copy of this form/.test(x));
  check('K7 the sole Unown A and the best copy of a duplicate form are kept (round 3)', roster.map(only), [true, true, false, false]);
})();

(function k8StaleTierNote() {
  const day = 864e5, iso = d => new Date(Date.now() - d * day).toISOString().slice(0, 10);
  const p = mon('Rattata', [5, 5, 5]);
  const run = mech => { const { ctx, c } = keepCtx([p], {}, {}, mech); const f = ctx.keepFull(p, c); return [f.notes.length, f.all.length]; };
  check('K8 30-day-old PVP_TIER_ASOF adds a note and blocks nothing', run({ ...m, PVP_TIER_ASOF: iso(30) }), [1, 0]);
  check('K8 a 5-day-old date adds none', run({ ...m, PVP_TIER_ASOF: iso(5) }), [0, 0]);
  check('K8 without PVP_TIER_ASOF it falls back to TIER_TRENDS.updated', [run({ ...m, PVP_TIER_ASOF: null, TIER_TRENDS: { updated: iso(40), changes: [] } })[0], run({ ...m, PVP_TIER_ASOF: null, TIER_TRENDS: { updated: iso(2), changes: [] } })[0]], [1, 0]);
})();

// ---- EVOLVE ---------------------------------------------------------------------------------------------------
const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'evolvesToName'];
const evoCtx = (items, candy, more) => make([...EVO_FNS, ...(more || [])], { candyStockFor: () => ({ candy, xlCandy: null }), pvpFormName: p => p.name }, { evoTable: {}, evolutionItems: items || {} });
const unmeasured = (name, o) => ({ idx: nextIdx++, name, form: '', ...o });
const measured = (name, ivs, o) => mon(name, ivs, o);

(function e1ItemBlockedFallsBackToItemFreeSibling() {
  const ctx = evoCtx({ sinnohStone: 0, kingsRock: 0, sweetApple: 0, tartApple: 1, syrupyApple: 0 }, 500);
  const to = n => ctx.evoRecordFor(unmeasured(n)).to;
  check('E1 Slowpoke, Poliwhirl fall back to Slowbro, Poliwrath; Kirlia, Snorunt with no gender logged name no target (round 4: gender unknown)', ['Kirlia', 'Snorunt', 'Slowpoke', 'Poliwhirl'].map(to), [null, null, 'Slowbro', 'Poliwrath']);
  check('E1 Applin goes to the apple that is in the bag (Flapple)', to('Applin'), 'Flapple');
  check('E1 an unknown-gender Kirlia is not ready, and says why (round 4)', [ctx.evoInfoFor(unmeasured('Kirlia')).ready, ctx.evoInfoFor(unmeasured('Kirlia')).open], [null, 'gender unknown']);
  const none = evoCtx({ sweetApple: 0, tartApple: 0, syrupyApple: 0 }, 500);
  check('E1 Applin with no apple at all stays blocked', none.evoInfoFor(unmeasured('Applin')).ready, false);
  const unlogged = evoCtx({}, 500);
  check('E1 an item count never logged is not treated as zero: Applin stays unknown (null), not blocked', unlogged.evoInfoFor(unmeasured('Applin')).ready, null);
})();

(function e2e3Queue() {
  const roster = [
    { idx: 'a', name: 'Kirlia', form: '', ivAvg: 80, ivMeasured: true, atkIV: 12, defIV: 12, staIV: 12 },
    { idx: 'b', name: 'Onix', form: '', ivAvg: 80 },
    { idx: 'c', name: 'Pidgey', form: '', ivAvg: 80 },
    { idx: 'd', name: 'Rattata', form: '', ivAvg: 80 }
  ];
  const ctx = make([...EVO_FNS, 'evolveQueue', 'buildOptimizePlan', 'keepRules'], {
    candyStockFor: () => ({ candy: 500, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => roster, keepContext: () => ({ typeBest: {} }),
    keepReasons: p => (p.idx === 'c' ? [] : ['kept']), eventHeldIds: () => new Set(['d']), bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: () => ({ value: 0, iv: 0, bonus: 0, measured: false, why: '' }), transferSafePool: () => [], hasRaidRole: () => false
  }, { evoTable: {}, evolutionItems: { sinnohStone: 0, metalCoat: 0 }, completedIds: [] });
  check('E1 an item count of 0 no longer hides Kirlia from the queue', ctx.evolveQueue().map(r => r.p.name + '>' + r.evo.to), ['Kirlia>null']);
  check('E2 evolveSoon holds only what the queue lists (not the item-blocked Onix, the unkept Pidgey or the event-held Rattata); Kirlia has no target yet (round 4)', ctx.buildOptimizePlan(roster).evolveSoon.map(p => p.name), []);
  // A species the evolution tables do not know but an import gave an evolvesTo (new release): the plan must not throw.
  const legacy = { idx: 'z', name: 'Zzzmon', form: '', ivAvg: 90, great: { evolvesTo: 'Zzzevo' } };
  let threw = null, soon = null;
  try { roster.push(legacy); soon = ctx.buildOptimizePlan(roster).evolveSoon.map(p => p.name); } catch (e) { threw = e.message; } finally { roster.pop(); }
  check('E2 a species with only a legacy evolvesTo does not crash the plan and is left in (nothing is known against it)', [threw, soon], [null, ['Zzzmon']]);
})();

(function e3LureAndTaskEvolutions() {
  const ctx = evoCtx({}, 999);
  const info = (n, o) => { const i = ctx.evoInfoFor(unmeasured(n, o)); return [i.req && /lure|task/i.test(i.req), i.ready === true]; };
  check('E3 Magneton, Nosepass, Charjabug need a lure and are not ready', ['Magneton', 'Nosepass', 'Charjabug'].map(n => info(n)), [[true, false], [true, false], [true, false]]);
  check('E3 Galarian Yamask needs a task; plain Yamask does not', [info('Yamask', { form: 'Galarian' }), info('Yamask')], [[true, false], [null, true]]);
  check('E3 Eevee to Umbreon / Espeon by buddy task is not ready; to Vaporeon it is', [info('Eevee', { evoPick: 'Umbreon' }), info('Eevee', { evoPick: 'Espeon' }), info('Eevee', { evoPick: 'Vaporeon' })], [[true, false], [true, false], [null, true]]);
})();

(function e4e5Branches() {
  const ctx = evoCtx({}, 999);
  const names = p => (ctx.evoBranchOptions(p) || { opts: [] }).opts.map(o => o.name);
  check('E4 Kubfu offers the Single Strike and Rapid Strike Urshifu', names(unmeasured('Kubfu')), ['Urshifu-single-strike', 'Urshifu-rapid-strike']);
  const r = ctx.evoRecordFor(unmeasured('Kubfu', { evoPick: 'Urshifu-rapid-strike' }));
  check('E4 a picked style is the target, at Kubfu\'s 200 candy', [r.to, r.candy], ['Urshifu-rapid-strike', 200]);
  check('E5 Galarian Slowpoke offers Slowbro and Slowking; Slowking needs no King\'s Rock', [names(unmeasured('Slowpoke', { form: 'Galarian' })), ctx.evoRecordFor(unmeasured('Slowpoke', { form: 'Galarian', evoPick: 'Slowking' })).itemKey], [['Slowbro', 'Slowking'], null]);
  check('E5 a Galarian form without branches (Meowth) and an unrelated form (Costume) still offer none', [names(unmeasured('Meowth', { form: 'Galarian' })), names(unmeasured('Eevee', { form: 'Costume' }))], [[], []]);
  check('E5 plain Slowpoke is unchanged', names(unmeasured('Slowpoke')), ['Slowbro', 'Slowking']);
})();

(function e6DefaultFollowsBestSibling() {
  const ctx = evoCtx({}, 999);
  const best = (p, open) => ctx.evoBranchOptions(p).opts.filter(o => !open || !o.req).sort((a, b) => (b.value == null ? -1 : b.value) - (a.value == null ? -1 : a.value))[0].name;
  // Pick spreads where the best-ranked sibling is not the first one in the table.
  const trials = [['Eevee', [0, 15, 15], true], ['Eevee', [15, 15, 15], true], ['Cosmoem', [2, 15, 14], false], ['Charcadet', [1, 14, 15], false], ['Cosmoem', [15, 0, 0], false]];
  const rows = trials.map(([n, ivs, open]) => { const p = measured(n, ivs); const to = ctx.evoRecordFor(p).to; return [to === best(p, open), to]; });
  check('E6 an unpicked Eevee names no target (round 4); Cosmoem / Charcadet follow their best-ranked sibling', rows.map(r => r[0]), [false, false, true, true, true]);
  check('E6 the unpicked Eevee target is null', [rows[0][1], rows[1][1]], [null, null]);
  check('E6 the default is not simply the first branch for at least one of them', rows.some(([, to], i) => to !== { Eevee: 'Vaporeon', Cosmoem: 'Solgaleo', Charcadet: 'Armarouge' }[trials[i][0]]), true);
  check('E6 a saved pick still wins', ctx.evoRecordFor(measured('Eevee', [15, 15, 15], { evoPick: 'Jolteon' })).to, 'Jolteon');
})();

(function e7OverCapOnLevelRange() {
  const ctx = make(['evolveValueOf', 'isShadow', 'ivsOf', 'needsAppraisal'], {
    pvpAssess: (p, lk) => (lk === 'great' ? { rank: 95, tier: 'A', tierRank: 1 } : null), pvpFormName: () => 'Azumarill', leagueUsable: () => false, leagueBestFor: () => []
  });
  const run = (lo, hi) => ctx.evolveValueOf(measured('Marill', [15, 15, 15], { lvlMin: lo, lvlMax: hi }), {}).overCap;
  check('E7 a single level that lands over the cap warns', !!run(40, 40), true);
  check('E7 a single level that stays under does not', run(10, 10), null);
  check('E7 a level range is judged at its top end and warns', !!run(10, 40), true);
  check('E7 a range whose top end is under the cap does not', run(10, 12), null);
})();

if (failures.length) { console.error('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('test_keep_evolve_fixes: ' + pass + ' checks passed');
