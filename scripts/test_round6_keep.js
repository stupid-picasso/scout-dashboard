#!/usr/bin/env node
/** test_round6_keep.js - round 6 keep / transfer gaps: Legendary best-two slots, regional form league slots, untradable trade picks, background / costume duplicates, spare pool, form collectors, soft-reason cut score. */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.R6_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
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

const FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'leagueCopyBeats', 'leagueIndexOf', 'leagueListFor', 'leagueWinner', 'leagueBestFor', 'replacedBy', 'isShadow', 'isPurified', 'needsAppraisal'];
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
const isLeg = x => /^Legendary, one of your best two/.test(x);

(function r1() {
  const mt = [mon('Mewtwo', [15, 15, 14], { favorite: true }), mon('Mewtwo', [15, 15, 14], { shadowPurified: '2', purified: true }), mon('Mewtwo', [13, 13, 13]), mon('Mewtwo', [12, 12, 12]), mon('Mewtwo', [11, 11, 11])];
  const k = kctx(mt, {}, { isPurified: p => !!p.purified });
  check('R1 favourite and purified copies do not use a best-two slot', mt.map(p => allOf(k.ctx, k.c, p).some(isLeg)), [true, true, true, true, false]);
})();

(function r2() {
  const mk = (name, form, ivs) => mon(name, ivs, { form, great: { rankPct: 95, evolvesTo: '' } });
  const rk = { 'Diglett|Alolan': 95, 'Diglett|': 96 };
  const alo = mk('Diglett', 'Alolan', [14, 15, 14]), pl = mk('Diglett', '', [14, 15, 15]);
  const roster = [alo, pl];
  const stubs = {
    pvpAssess: (p, lk) => lk === 'great' ? { tier: 'A', tierRank: 1, rank: rk[p.name + '|' + p.form] } : null, gradeMeets: () => true, leagueUsable: () => false,
    evoChainNames: p => [p.name], evoInfoFor: () => null, needsAppraisal: () => false, goodLeagues: null
  };
  const mech = { ...m, pvpTierFor: () => null };
  const k = kctx(roster, {}, { ...stubs, goodLeagues: undefined }, mech);
  // real goodLeagues
  const ctx = make(['goodLeagues', ...FNS.filter(f => f !== 'goodLeagues')], { ...STUBS, ...stubs, roster, goodLeagues: undefined, keepRules() { return { maxGoodTierRank: 3, readyTierRank: 1 }; } }, { cutTarget: 300 }, mech);
  ctx.goodLeagues = new Function('p', 'grade', body('goodLeagues(p, grade) {')).bind(ctx);
  const c = ctx.keepContext(roster);
  check('R2 Alolan and plain Diglett each get their own Best Great League copy', roster.map(p => ctx.leagueBestFor(p, c).some(x => /^Best Great/.test(x))), [true, true]);
  check('R2 neither is replaced by the other form', roster.map(p => ctx.replacedBy(p, c)), [null, null]);
  const st = [mk('Stunfisk', 'Galarian', [14, 15, 14]), mk('Stunfisk', 'Galarian', [10, 10, 10])];
  rk['Stunfisk|Galarian'] = 95;
  const c2 = ctx.keepContext(st);
  check('R2 two Galarian Stunfisk still share one slot', st.map(p => ctx.leagueBestFor(p, c2).length), [1, 0]);
})();

(function r3() {
  const roster = [mon('Pikachu', [2, 2, 2], { rank: 80 }), mon('Pikachu', [3, 3, 3], { rank: 80, shadowPurified: '1' }), mon('Mew', [2, 2, 2], { rank: 80 }), mon('Eevee', [2, 2, 2], { rank: 80 })];
  const ctx = make(['tradeAdvice', 'isShadow'], {
    roster, effectiveRosterForMatch() { return this.roster; }, keepContext: () => ({}), keepReasons: () => [], ivFloorOf: p => Math.min(p.atkIV, p.defIV, p.staIV),
    isPvpWorthy: () => false, sizeProtected: () => false, needsAppraisal: () => false, bestRank: p => p.rank
  }, {});
  const lucky = ctx.tradeAdvice().lucky.map(x => x.p.name + (ctx.isShadow(x.p) ? '*' : ''));
  check('R3 lucky trade list leaves out Shadow and Mythical', lucky.sort(), ['Eevee', 'Pikachu']);
  const sh = [mon('Pikachu', [14, 14, 14], { rank: 95 }), mon('Pikachu', [2, 2, 2], { rank: 70, shadowPurified: '1' }), mon('Pikachu', [2, 3, 2], { rank: 70 })];
  ctx.roster = sh;
  check('R3 duplicate-trade list leaves out Shadow losers', ctx.tradeAdvice().dupes.map(d => ctx.isShadow(d.loser)), [false]);
  const line = SRC.split('\n').find(l => /const luckyTrade = roster\.filter/.test(l));
  const mk = (r, o) => new Function('roster', 'dexCounts', 'R', 'notDone', 'keepCtx', 'with(this){' + line.trim() + ' return luckyTrade; }').call(o, r, { 151: 2, 25: 2 }, { luckyTradeIvBelow: 90 }, () => true, {});
  const pool = [mon('Mew', [2, 2, 2]), mon('Mew', [2, 2, 2]), mon('Pikachu', [2, 2, 2], { shadowPurified: '1' }), mon('Pikachu', [2, 2, 2])];
  pool.forEach(p => { p.dex = p.name === 'Mew' ? 151 : 25; });
  const o = { mechanics: m, isShadow: p => p.shadowPurified === '1', keepReasons: () => [] };
  check('R3 optimize-plan lucky trade leaves out Shadow and Mythical', mk(pool, o).map(p => p.name + p.shadowPurified), ['Pikachu0']);
})();

(function r4() {
  const bg = [mon('Pikachu', [9, 9, 9], { background: true }), mon('Pikachu', [5, 5, 5], { background: true, backgroundKind: 'Go Fest 2023' }), mon('Pikachu', [3, 3, 3], { background: true, backgroundKind: 'Worlds 2024' })];
  const k = kctx(bg);
  check('R4 unlabelled copy ahead of two labelled kinds: neither labelled copy is an extra', bg.map(p => allOf(k.ctx, k.c, p).filter(x => /^Event background/.test(x))), [['Event background'], ['Event background'], ['Event background']]);
  const co = [mon('Pikachu', [9, 9, 9], { costume: true, shiny: true }), mon('Pikachu', [3, 3, 3], { costume: true })];
  const k2 = kctx(co);
  check('R4 plain costume copy behind a shiny costume copy is its own first copy', allOf(k2.ctx, k2.c, co[1]).filter(x => /^Costume/.test(x)), ['Costume']);
  const co2 = [mon('Pikachu', [9, 9, 9], { costume: true }), mon('Pikachu', [3, 3, 3], { costume: true })];
  const k3 = kctx(co2);
  check('R4 a second plain costume copy is still an extra', allOf(k3.ctx, k3.c, co2[1]).filter(x => /^Costume/.test(x)), ['Costume, extra copy']);
})();

(function r5() {
  const r = [mon('Pikachu', [15, 15, 14], { costume: true }), mon('Pikachu', [14, 14, 14]), mon('Pikachu', [8, 8, 8]), mon('Pikachu', [7, 7, 7])];
  const k = kctx(r);
  check('R5 a costume copy does not take the best-IV job: the 93% normal copy has a reason', [1, 2, 3].map(i => !!k.ctx.extraCopyOf(r[i], k.c)), [false, true, true]);
})();

(function r6() {
  const fc = kctx([]).ctx.keepRules().formCollectors;
  check('R6 added form collectors (distinct forms in BASE_STATS_BY_FORM)', [351, 479, 745, 744, 746, 681].map(d => fc.indexOf(d) >= 0), Array(6).fill(true));
  check('R6 gender-only species are not collectors', [678, 668, 592, 593].map(d => fc.indexOf(d) >= 0), Array(4).fill(false));
  [351, 479, 745, 744, 746, 681].forEach(d => check('R6 data has 2+ forms for ' + d, Object.keys(m.BASE_STATS_BY_FORM).filter(x => x.indexOf(d + '_') === 0).length >= 2, true));
})();

(function r7() {
  const a = mon('Pikachu', [6, 6, 6], {}), b = mon('Raichu', [10, 10, 10], {});
  const k = kctx([a, b], {}, { maxTopFor: p => p === a ? 'Max attacker: top 2 for Electric Max Attacks' : null });
  check('R7 a soft Max attacker reason ranks above a no-reason copy with a better IV', k.ctx.cutScoreRows([a, b], k.c).map(r => r.p === a ? 'A' : 'B'), ['B', 'A']);
})();

if (failures.length) { console.log('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('OK ' + pass + ' checks passed');
