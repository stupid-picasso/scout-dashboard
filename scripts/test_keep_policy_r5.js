#!/usr/bin/env node
/**
 * test_keep_policy_r5.js - keep policy round 5 (owner-approved):
 *   F1 a best league copy of a tier B species is a SOFT keep (the Keep best target can release it); tier S and A stay hard locks
 *   F2 a copy in a tag list is held whatever the target says
 *   F3 a ready (powered-up) copy is replaced only by a copy that is clearly better once its power-up is counted
 *   F4 a copy with no moves on file that is good in a league, held back from "replaced" only by a better copy's known moves, is a soft keep
 *   F5 the lucky-trade fodder never includes a league-useful copy and is the lowest-value eight, whatever the roster order
 * USAGE: node scripts/test_keep_policy_r5.js     SCOUT_SRC=<path> runs it on another copy of the source (each check must fail on the old one)
 */
const fs = require('fs'), path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();
function method(name) {
  const mm = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!mm) return null;
  const open = mm.index + mm[0].length - 1; let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mm[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function make(names, stubs, state) {
  const c = { mechanics: m, state: state || {}, ...stubs };
  names.forEach(n => { const f = method(n); if (f) c[n] = f.bind(c); });
  return c;
}
const KEEP = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'bTierLeagues', 'replacedBy', 'leagueIndexOf', 'leagueListFor', 'leagueWinner', 'leagueCopyBeats', 'moveCoverOk', 'leaguePowerPenalty', 'leagueEffRank', 'isShadow', 'isPurified', 'needsAppraisal'];
const STUBS = {
  memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; },
  sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: p => p.best || [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
  risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: p => p.tag || null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
  megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
  evoChainNames: q => [q.name], evoInfoFor: () => null, moveKey: n => String(n).toLowerCase(), goodLeagues: p => p.gl || [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0
};
let nextIdx = 1;
const mon = (name, ivs, o) => { const [a, d, s] = ivs; return { idx: nextIdx++, name, dex: m.resolveDexByName(name), form: '', ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100, cp: 500, shadowPurified: '0', great: { rankPct: 50 }, quickMove: 'Mud Shot', chargeMove: 'Rock Slide', ...o }; };
const kctx = (roster, state) => { const c = make(KEEP, { ...STUBS, roster }, { cutTarget: 300, ...state }); return { c, k: c.keepContext(roster) }; };
const GL = tier => [{ lk: 'great', rank: 96, to: 'x', form: '', tierRank: tier }];
const BEST = ['Best Great League copy (rank 96%)'];

// F1: tier B best league copy is soft, tier A is hard
(function f1() {
  const b = mon('Stunfisk', [3, 14, 14], { gl: GL(2), best: BEST }), a = mon('Stunfisk', [3, 14, 14], { gl: GL(1), best: BEST });
  const { c, k } = kctx([a, b]);
  const fa = c.keepFull(a, k), fb = c.keepFull(b, k);
  t.ok('F1 tier A best copy is a hard lock', fa.hard.some(x => /^Best Great League copy/.test(x)) && fa.soft.length === 0, fa);
  t.ok('F1 tier B best copy is soft, not protected', fb.soft.some(x => /^Best Great League copy/.test(x)) && !fb.hard.some(x => /^Best Great League copy/.test(x)) && fb.prot.length === 0, fb);
  const mix = mon('Stunfisk', [3, 14, 14], { gl: [...GL(1), { lk: 'ultra', rank: 95, to: 'x', form: '', tierRank: 2 }], best: [...BEST, 'Best Ultra League copy (rank 95%)'] });
  const fm = c.keepFull(mix, k);
  t.eq('F1 per league: Great (A) hard, Ultra (B) soft', [fm.hard.map(x => x.slice(0, 22)), fm.soft.map(x => x.slice(0, 22))], [['Best Great League copy'], ['Best Ultra League copy']]);
  // the Keep best target releases the B copy first and never the A copy
  const junk = mon('Rattata', [1, 1, 1]);
  const r = [a, b, junk], k2 = kctx(r, { cutTarget: 1 });
  t.eq('F1 over the target a tier B best copy can go, a tier A one stays', [a, b].map(p => k2.c.keepReasons(p, k2.k).length > 0), [true, false]);
})();

// F2: a tag-list member is never released by the Keep best target
(function f2() {
  const tagged = [mon('Wooper', [2, 2, 2], { tag: 'In the PvP-Great-S group' }), mon('Swablu', [2, 2, 2], { tag: 'Worth building: in the PvP-Great-Build group' })];
  const roster = [mon('Rattata', [1, 1, 1]), ...tagged, mon('Pidgey', [1, 1, 1])];
  const { c, k } = kctx(roster, { cutTarget: 1 });
  t.eq('F2 tag members stay at a target of 1', tagged.map(p => c.keepReasons(p, k).length > 0), [true, true]);
  t.eq('F2 the cut rows report a tag member as locked, so it can neither float nor be listed', tagged.map(p => c.cutScoreRows(roster, k).find(r => r.p === p).keep.length > 0), [true, true]);
  t.eq('F2 the keep check still calls it a soft reason (so the keeper screens are unchanged)', tagged.map(p => c.keepFull(p, k).soft.length), [1, 1]);
  t.eq('F2 junk still goes', [roster[0], roster[3]].map(p => c.keepReasons(p, k).length), [0, 0]);
})();

// F4: no moves on file, good in a league, only kept from "Replaced by" by the better copy's known moves: a soft keep
(function f4() {
  const GLV = r => [{ lk: 'great', rank: r, to: 'cubone', form: '', tierRank: 1 }];
  const mk = (rank, o) => mon('Cubone', [3, 14, 14], { gl: GLV(rank), cp: 1480, ...o });
  const run = (winnerMoves, extra) => {
    const w = mk(98, winnerMoves ? {} : { quickMove: null, chargeMove: null }), p = mk(95, { quickMove: null, chargeMove: null, ...extra }), roster = [w, p];
    const c = make(KEEP, { ...STUBS, roster, leagueBestFor: q => (q === w ? BEST : []) }, { cutTarget: 300 }), k = c.keepContext(roster);
    return { c, k, w, p, has: c.keepFull(p, k).soft.some(x => /^Good league copy, moves not on file/.test(x)), replaced: !!c.replacedBy(p, k) };
  };
  const a = run(true), b = run(false), d = run(true, { quickMove: 'Mud Shot', chargeMove: 'Bone Club' }), e = run(true, { gl: [] });
  t.eq('F4 winner has moves, this copy none: not replaced, soft keep', [a.replaced, a.has], [false, true]);
  t.eq('F4 neither has moves: replaced as before, no hold', [b.replaced, b.has], [true, false]);
  t.eq('F4 this copy has moves: no hold', d.has, false);
  t.eq('F4 not good in any league: no hold', e.has, false);
  const roster = [a.w, a.p];
  const under = make(KEEP, { ...STUBS, roster, leagueBestFor: q => (q === a.w ? BEST : []) }, { cutTarget: 300 }), ku = under.keepContext(roster);
  t.eq('F4 under the target it is held', under.keepReasons(a.p, ku).length > 0, true);
})();

// F3: a ready copy is replaced only by a clearly better one
(function f3() {
  const mk = list => {
    const c = make(['leagueCopyBeats', 'leagueIndexOf', 'leagueListFor', 'leagueWinner', 'leagueBestFor', 'replacedBy', 'moveCoverOk', 'leaguePowerPenalty', 'leagueEffRank', 'keepRules'], {
      roster: list, isShadow: () => false, evoChainNames: q => [q.name], evoInfoFor: () => null, moveKey: n => String(n).toLowerCase(),
      goodLeagues(q) { return [{ lk: 'great', rank: q.r, to: String(q.name).toLowerCase(), form: '' }]; }
    });
    return { c, ctx: { roster: list } };
  };
  const g = (r, cp, o) => ({ idx: nextIdx++, name: 'Sableye', form: '', dex: 302, cp, r, ivAvg: 90, quickMove: 'Shadow Claw', chargeMove: 'Foul Play', ...o });
  const rep = (list, p) => { const x = mk(list); const w = x.c.replacedBy(p, x.ctx); return w ? w.q.idx : null; };
  let ready = g(95.0, 1480), weak = g(96.5, 900);
  t.eq('F3 a ready copy is not replaced by an unpowered one 1.5 points better', rep([ready, weak], ready), null);
  t.eq('F3 ...and the unpowered one is the one that is replaced', rep([ready, weak], weak), ready.idx);
  ready = g(95.0, 1480); const small = g(95.5, 700);
  t.eq('F3 0.5 points is not enough either', rep([ready, small], ready), null);
  ready = g(95.0, 1480); const clear = g(99.0, 900);
  t.eq('F3 a clearly better unpowered copy still replaces the ready one', rep([ready, clear], ready), clear.idx);
  const r1 = g(95.0, 1450), r2 = g(95.5, 1470);
  t.eq('F3 two ready copies: any gain wins, as before', rep([r1, r2], r1), r2.idx);
  const u1 = g(96.0, 800), u2 = g(96.5, 800);
  t.eq('F3 two unpowered copies: any gain wins, as before', rep([u1, u2], u1), u2.idx);
  const x = mk([]), pen = (cp) => (typeof x.c.leaguePowerPenalty === 'function' ? x.c.leaguePowerPenalty({ cp }, 'great') : null);
  t.eq('F3 power-up penalty: 0 when ready, grows as the CP falls', [pen(1500), pen(1380) === 0, pen(1000) < pen(300), pen(1379) >= 2], [0, true, true, true]);
})();

// F5: lucky-trade fodder
(function f5() {
  const line = SRC.split('\n').find(l => /const luckyTrade = roster\.filter/.test(l));
  const run = (roster, ctx) => new Function('roster', 'dexCounts', 'R', 'notDone', 'keepCtx', 'with(this){' + line.trim() + ' return luckyTrade; }').call(ctx, roster, { 25: 99 }, { luckyTradeIvBelow: 90, luckyTradeKeepRank: 95 }, () => true, {});
  const rk = new Map();
  const ctx = make(['luckyFodderSkip', 'luckyFodderCmp', 'keepRules'], { isShadow: () => false, keepReasons: () => [], mechanics: m, bestRank: p => rk.get(p.idx) || 0 });
  const mkp = (iv, cp, rank) => { const p = mon('Pikachu', [iv, iv, iv], { cp }); p.dex = 25; rk.set(p.idx, rank); return p; };
  const pool = [mkp(8, 300, 40), mkp(2, 900, 60), mkp(5, 100, 96), mkp(1, 200, 99), mkp(2, 500, 50), mkp(3, 400, 10), mkp(4, 100, 20), mkp(6, 100, 30), mkp(7, 100, 30), mkp(9, 100, 30), mkp(10, 100, 30), mkp(11, 100, 30)];
  const out = run(pool, ctx), names = out.map(p => p.ivAvg);
  t.ok('F5 no league-useful copy (rank 95+) is fodder', out.every(p => rk.get(p.idx) < 95), out.map(p => rk.get(p.idx)));
  t.eq('F5 eight copies, lowest IV first, ties by league rank then CP', names, [2, 2, 3, 4, 6, 7, 8, 9].map(v => v / 15 * 100 * 1).map(x => x));
  t.eq('F5 the same eight whatever the roster order', run(pool.slice().reverse(), ctx).map(p => p.idx), out.map(p => p.idx));
})();

t.exit();
