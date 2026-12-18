#!/usr/bin/env node
/**
 * test_keep_hard_protect.js - owner policy: three keep reasons are HARD (the Keep best cut never drops them), and saved teams are a hard reason.
 *   H1 a top-IV 98%+ copy of a species  H2 a best league copy  H3 a Master League tier S copy   (tier A stays soft: the cut can still release it)
 *   H4 the extra-copy rule keeps them   H5 saved team = hard reason on keepFull().all (trade path) and keepReasons (transfer path); a stale idx protects nothing
 *   P  property test (seeded RNG): protected => never suggestible at any cut; no cut: adding a protection never makes anything suggestible;
 *      the protected set is independent of roster order; repeating the call gives the same answer.
 * USAGE: node scripts/test_keep_hard_protect.js     KHP_SRC=<path> runs it on another copy of the source (used to prove it fails on origin/main)
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.KHP_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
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
const flagCut = k => k.ctx.state.cutTarget;
const kept = (k, p) => k.ctx.keepReasons(p, k.c).length > 0;
const filler = (n, name) => Array.from({ length: n }, (_, i) => mon(name || 'Zubat', [3, 4, 5 + (i % 3)], { cp: 100 + i, ivAvg: 20 + i * 0.01 }));
const G = 'Best Great League copy (rank 99%)';

// H1 top-IV 98%+: roster over a tiny cut target, so only a hard reason holds
{ const top = mon('Garchomp', [15, 15, 14], { cp: 2000 }), lo = mon('Garchomp', [8, 8, 8], { cp: 1500 }), ninety = mon('Garchomp', [14, 13, 14], { cp: 1800 });   // 93% (soft IV reason only)
  const k = env([top, lo, ninety, ...filler(12)], { cutTarget: 3 });
  t.ok('H1 the top-IV 98%+ copy is kept at a tiny cut target', kept(k, top), k.ctx.keepFull(top, k.c));
  t.ok('H1 its IV reason is hard', k.ctx.keepFull(top, k.c).hard.some(x => /^IV 98/.test(x)) && !k.ctx.keepFull(top, k.c).soft.length, k.ctx.keepFull(top, k.c));
  t.ok('H1 the reason wording is unchanged', k.ctx.keepFull(top, k.c).all[0] === 'IV 98%', k.ctx.keepFull(top, k.c).all);
  t.ok('H1 a lower copy is not protected by it', !k.ctx.keepFull(lo, k.c).hard.length);
  // 93% (not 98%): the old soft behaviour is unchanged, the cut may still release it
  const k2 = env([ninety, ...filler(12)], { cutTarget: 2 });
  t.ok('H1b a 93% copy is still soft', k2.ctx.keepFull(ninety, k2.c).soft.length > 0 && !k2.ctx.keepFull(ninety, k2.c).hard.length, k2.ctx.keepFull(ninety, k2.c)); }
// H1c a tie at the top keeps exactly one copy, the better ranked, whatever the order
{ const a = mon('Garchomp', [15, 15, 14], { cp: 2000 }), b = mon('Garchomp', [14, 15, 15], { cp: 2100 });
  const rk = new Map([[a.idx, 60], [b.idx, 90]]);
  const n = ros => { const k = env(ros, { cutTarget: 2 }, null, null, rk); return ros.filter(p => (p === a || p === b) && k.ctx.keepFull(p, k.c).hard.length).map(p => p.idx); };
  t.eq('H1c exactly one of a top-IV tie is protected, the better ranked', n([a, b, ...filler(8)]), [b.idx]);
  t.eq('H1c the same copy with the roster reversed', n([...filler(8), b, a]), [b.idx]); }
// H1d unmeasured IVs never count as a top copy
{ const e = mon('Garchomp', [15, 15, 15], { ivMeasured: false, cp: 2000 }), k = env([e, ...filler(8)], { cutTarget: 2 });
  t.ok('H1d an estimated 100% is not a protected top copy (it is held for its own reason, not this one)', !(k.ctx.protectedTopIv && k.ctx.protectedTopIv(k.c).has(e))); }
// H2 best league copy
{ const best = mon('Medicham', [2, 14, 15], { cp: 1490 }), other = mon('Medicham', [2, 13, 14], { cp: 1480 });
  const k = env([best, other, ...filler(12)], { cutTarget: 3 }, new Map([[best.idx, [G]]]));
  t.ok('H2 the best league copy is kept at a tiny cut target', kept(k, best), k.ctx.keepFull(best, k.c));
  t.ok('H2 its reason is hard and its wording unchanged', k.ctx.keepFull(best, k.c).hard.includes(G) && !k.ctx.keepFull(best, k.c).soft.length);
  t.ok('H2 the non-best copy is not kept for it', !kept(k, other)); }
{ for (const r of ['Best Ultra League copy (rank 97%)', 'Best Little Cup copy (rank 96%)']) { const p = mon('Medicham', [2, 14, 15]), k = env([p, ...filler(12)], { cutTarget: 3 }, new Map([[p.idx, [r]]])); t.ok('H2 ' + r.slice(0, 22) + ' is hard', kept(k, p) && k.ctx.keepFull(p, k.c).hard.includes(r)); } }
// H3 Master League tier S hard, tier A soft
{ const s = mon('Metagross', [10, 12, 13], { cp: 4000 }), a = mon('Garchomp', [10, 12, 13], { cp: 4000 });
  const mb = new Map([[s.idx, { tier: 'S', name: 'Metagross' }], [a.idx, { tier: 'A', name: 'Garchomp' }]]);
  const k = env([s, a, ...filler(12)], { cutTarget: 3 }, null, mb);
  t.ok('H3 tier S is kept at a tiny cut target', kept(k, s), k.ctx.keepFull(s, k.c));
  t.ok('H3 tier S reason is hard, wording unchanged', k.ctx.keepFull(s, k.c).hard.includes('Master League tier S'));
  t.ok('H3 tier A stays soft', k.ctx.keepFull(a, k.c).soft.includes('Master League tier A') && !k.ctx.keepFull(a, k.c).hard.length);
  t.ok('H3 tier A is released by the cut (unchanged)', !kept(k, a)); }
// H4 the extra-copy rule (3+ ordinary copies) does not strip the protections
{ const lo = [mon('Medicham', [1, 2, 3], { cp: 700 }), mon('Medicham', [2, 2, 3], { cp: 710 })], best = mon('Medicham', [1, 3, 4], { cp: 900 });
  const k = env([...lo, best, ...filler(10)], { cutTarget: 2 }, new Map([[best.idx, [G]], [lo[0].idx, [G.replace('Great', 'Ultra')]]]));
  t.ok('H4 a protected league copy survives the extra-copy rule', kept(k, best) && kept(k, lo[0]), [k.ctx.keepFull(best, k.c), k.ctx.keepFull(lo[0], k.c)]); }
// H5 saved teams
{ const a = mon('Azumarill', [2, 3, 4], { cp: 1200 }), b = mon('Azumarill', [2, 3, 5], { cp: 1210 });
  const team = { id: 'tm-1', name: 'Great team', league: 'great', members: [{ name: 'Azumarill', form: null, idx: a.idx, cp: 1200 }] };
  const k = env([a, b, ...filler(12)], { cutTarget: 3, savedTeams: [team] });
  t.ok('H5 a saved-team member is kept at a tiny cut target', kept(k, a));
  t.ok('H5 the reason says which team', k.ctx.keepFull(a, k.c).hard.includes('In your saved team Great team'), k.ctx.keepFull(a, k.c));
  t.ok('H5 the trade path (keepFull.all / tradeKeepReasons) sees it', k.ctx.tradeKeepReasons(a, k.c).includes('In your saved team Great team'));
  t.ok('H5 a copy outside the team is not held by it', !k.ctx.keepFull(b, k.c).all.some(x => /saved team/.test(x)));
  const stale = env([a, b, ...filler(12)], { cutTarget: 3, savedTeams: [{ ...team, members: [{ name: 'Machamp', idx: a.idx }] }] });
  t.ok('H5 a stale idx now holding another species protects nothing', !stale.ctx.keepFull(a, stale.c).all.some(x => /saved team/.test(x)));
  const mega = env([a, ...filler(12)], { cutTarget: 3, savedTeams: [{ ...team, members: [{ name: 'Mega Azumarill', idx: a.idx }] }] });
  t.ok('H5 a Mega label still names its base copy', mega.ctx.keepFull(a, mega.c).all.some(x => /saved team/.test(x)));
  const none = env([a, ...filler(12)], { cutTarget: 3, savedTeams: [] });
  t.ok('H5 no teams, no reason', !none.ctx.keepFull(a, none.c).all.some(x => /saved team/.test(x))); }

// P property test on generated rosters (seeded)
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const SPECIES = ['Garchomp', 'Medicham', 'Metagross', 'Azumarill', 'Zubat', 'Machamp', 'Snorlax'];
function gen(r) {
  nextIdx = 1000 + Math.floor(r() * 1e6) * 100;
  const n = 30 + Math.floor(r() * 50), ros = [], lb = new Map(), mb = new Map();
  for (let i = 0; i < n; i++) {
    const iv = () => Math.floor(r() * 16), p = mon(SPECIES[Math.floor(r() * SPECIES.length)], [iv(), iv(), iv()], { cp: 200 + i * 13 + Math.floor(r() * 12) + r(), favorite: r() < 0.05, shiny: r() < 0.03 });
    p.ivAvg = (p.atkIV + p.defIV + p.staIV) / 45 * 100 + i * 1e-4;   // distinct scores, so the cut has no ties to break by roster order
    if (r() < 0.12) lb.set(p.idx, [G]);
    if (r() < 0.06) mb.set(p.idx, { tier: r() < 0.5 ? 'S' : 'A', name: p.name });
    ros.push(p);
  }
  return { ros, lb, mb };
}
const sugg = (k, ros) => ros.filter(p => !kept(k, p)).map(p => p.idx).sort((a, b) => a - b);
const protectedIdx = (k, ros) => ros.filter(p => k.ctx.keepFull(p, k.c).prot && k.ctx.keepFull(p, k.c).prot.length).map(p => p.idx).sort((a, b) => a - b);
let bad = { never: 0, mono: 0, order: 0, idem: 0 }, nProt = 0, seeds = 40;
for (let seed = 1; seed <= seeds; seed++) {
  const r = rng(seed), { ros, lb, mb } = gen(r), cut = [5, 15, 25, 100000][seed % 4];
  const k = env(ros, { cutTarget: cut }, lb, mb), pr = protectedIdx(k, ros), s = new Set(sugg(k, ros));
  nProt += pr.length;
  if (pr.some(i => s.has(i))) bad.never++;
  // order independence: reversed and shuffled rosters protect and suggest the same Pokemon
  const rev = ros.slice().reverse(), sh = ros.slice().sort(() => r() - 0.5);
  for (const o of [rev, sh]) { const k2 = env(o, { cutTarget: cut }, lb, mb); if (JSON.stringify(protectedIdx(k2, o)) !== JSON.stringify(pr) || JSON.stringify(sugg(k2, o)) !== JSON.stringify([...s].sort((a, b) => a - b))) bad.order++; }
  // idempotent: a fresh context over the same roster, and a second call, agree
  const k3 = env(ros, { cutTarget: cut }, lb, mb); if (JSON.stringify(sugg(k3, ros)) !== JSON.stringify([...s].sort((a, b) => a - b)) || JSON.stringify(sugg(k, ros)) !== JSON.stringify([...s].sort((a, b) => a - b))) bad.idem++;
  // no cut: adding one more protection (a new league best on a random copy) never makes any Pokemon suggestible
  const none = env(ros, { cutTarget: 100000 }, lb, mb), before = new Set(sugg(none, ros));
  const pick = ros[Math.floor(r() * ros.length)], lb2 = new Map(lb); lb2.set(pick.idx, [G]);
  const none2 = env(ros, { cutTarget: 100000 }, lb2, mb), after = sugg(none2, ros);
  if (after.some(i => !before.has(i))) bad.mono++;
  // with a cut: the Pokemon that gains the protection is never suggestible
  const cutK = env(ros, { cutTarget: cut }, lb2, mb); if (!kept(cutK, pick)) bad.never++;
}
t.ok('P a protected Pokemon is never suggestible, at any cut', bad.never === 0, bad.never);
t.ok('P with no cut, adding a protection never makes a Pokemon suggestible', bad.mono === 0, bad.mono);
t.ok('P results do not depend on the roster order', bad.order === 0, bad.order);
t.ok('P results are idempotent', bad.idem === 0, bad.idem);
t.ok('P the generator produced protected Pokemon to test', nProt > 100, nProt);
t.exit();
