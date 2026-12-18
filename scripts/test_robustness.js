#!/usr/bin/env node
/**
 * test_robustness.js - the keep / transfer / evolve / tag code must not throw on odd or large rosters.
 * Extracts the real keepReasons, keepFull, floatCut, buildOptimizePlan, evolveQueue and tagGroups (and what they need) from
 * Scout Dashboard.dc.html and runs them over (a) an odd roster (null dex, unknown names, a legacy evolvesTo, form Costume, missing IVs,
 * NaN CP) and (b) a generated 300-Pokemon roster, including the hard-lock-versus-target case. No network.
 * USAGE: node scripts/test_robustness.js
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
// Real methods bound to a proxy: anything not extracted or stubbed answers null instead of throwing, and is listed in `missing`.
function make(names, stubs, state) {
  const missing = new Set();
  const ctx = { mechanics: m, state: state || {}, ...stubs };
  const px = new Proxy(ctx, { get(t, k) { if (k in t || typeof k !== 'string' || k[0] === '_') return t[k]; missing.add(k); return () => null; }, set(t, k, v) { t[k] = v; return true; } });
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(px);
  });
  return { ctx, missing };
}
let pass = 0; const failures = [];
function check(name, cond, info) { if (cond) pass++; else failures.push('  ' + name + (info ? '\n    ' + info : '')); }
function noThrow(name, fn) { try { const r = fn(); pass++; return r; } catch (e) { failures.push('  ' + name + ' threw: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e)); return undefined; } }

const NAMES = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal',
  'evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'ivsOf', 'evolvesToName',
  'evolveQueue', 'buildOptimizePlan', 'transferSafePool', 'isLowValueMon', 'tagGroups'];
let rnd = 12345;
const rand = () => (rnd = (rnd * 1664525 + 1013904223) % 4294967296) / 4294967296;
let nextIdx = 1;
const mon = (name, ivs, o) => {
  const [a, d, s] = ivs || [null, null, null];
  const ok = [a, d, s].every(Number.isFinite);
  return { idx: nextIdx++, name, dex: m.resolveDexByName(name), form: '', ivMeasured: ok, atkIV: a, defIV: d, staIV: s, ivAvg: ok ? (a + d + s) / 45 * 100 : null, cp: 500 + Math.floor(rand() * 2000), shadowPurified: '0', great: { rankPct: ok ? 40 + rand() * 60 : null }, ...o };
};
const STUBS = roster => ({
  memoDeps: () => 0, sameDeps: (a, b) => a === b, effectiveRosterForMatch: () => roster, raidRoleTypeBest: () => ({ r: {}, s: {} }),
  sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: p => (Number.isFinite(p.great && p.great.rankPct) && p.great.rankPct > 96 ? ['Best Great League copy'] : []), masterBestFor: () => null,
  hasRaidRole: p => !!p.raid, maxTopFor: () => null, risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null,
  formMismatchOf: () => null, megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
  goodLeagues: () => [], bestRank: p => (p.great && Number.isFinite(p.great.rankPct) ? p.great.rankPct : 0), masterRankFor: () => null, typesOf: () => [], starsOf: () => 0,
  candyStockFor: () => ({ candy: 300, xlCandy: null }), pvpFormName: p => p.name, eventHeldIds: () => new Set(), littleCupRisk: () => false,
  evolveValueOf: () => ({ value: 10, iv: 50, bonus: 0, measured: true, why: '' }), evoChainNames: p => [p.name],
  tagDefs: () => [{ key: 'g1', lk: 'great', tableKey: 'great', tier: 'S', kind: 'tag' }, { key: 'm1', lk: 'master', tier: 'S', kind: 'tag' }],
  cupAllows: () => true, pvpAssess: p => (Number.isFinite(p.ivAvg) ? { rank: p.ivAvg, tier: 'S', tierRank: 0, movesOk: true } : null), gradeMeets: () => true, gradeLimits: () => ({ excellent: 90 }),
  inBand: () => true, masterFormFor: () => null
});
const state = { cutTarget: 300, completedIds: [], evoTable: {}, evolutionItems: {} };
function suite(label, roster, target) {
  const { ctx, missing } = make(NAMES, STUBS(roster), { ...state, cutTarget: target });
  const c = noThrow(label + ' keepContext', () => ctx.keepContext(roster));
  if (!c) return null;
  noThrow(label + ' keepFull on every Pokemon', () => roster.forEach(p => { const f = ctx.keepFull(p, c); if (!Array.isArray(f.all) || !Array.isArray(f.soft) || !Array.isArray(f.hard)) throw new Error('bad shape'); }));
  noThrow(label + ' keepReasons on every Pokemon', () => roster.forEach(p => { if (!Array.isArray(ctx.keepReasons(p, c))) throw new Error('not an array'); }));
  const fl = noThrow(label + ' floatCut', () => ctx.floatCut(c));
  if (fl) check(label + ' floatCut numbers are finite and consistent', Number.isFinite(fl.taken) && fl.taken <= fl.overBy && fl.taken === fl.set.size, JSON.stringify({ taken: fl.taken, overBy: fl.overBy }));
  noThrow(label + ' cutScoreRows', () => ctx.cutScoreRows(roster, c));
  noThrow(label + ' evolveQueue', () => ctx.evolveQueue());
  const plan = noThrow(label + ' buildOptimizePlan', () => ctx.buildOptimizePlan(roster));
  if (plan) check(label + ' the plan lists are arrays', ['evolveSoon', 'powerUp', 'transferSafe'].every(k => !plan[k] || Array.isArray(plan[k])));
  noThrow(label + ' tagGroups', () => ctx.tagGroups());
  return { ctx, c, fl, missing };
}

// (a) an odd roster
(function odd() {
  const roster = [
    mon('Mystery', [5, 5, 5], { dex: null }), mon('Mystery', [6, 6, 6], { dex: null }), mon('Other Unknown', [1, 2, 3], { dex: undefined }),
    mon('Pikachu', [1, 1, 1], { form: 'Costume' }), mon('Pikachu', [2, 2, 2], { form: 'Costume', costume: true }), mon('Pikachu', [3, 3, 3], { costume: true, background: true }),
    mon('Rattata', null), mon('Rattata', [null, 5, 5]), mon('Pidgey', [4, 4, 4], { cp: NaN }), mon('Pidgey', [15, 15, 15], { cp: NaN, ivAvg: NaN }),
    mon('', [3, 3, 3]), { idx: nextIdx++, name: undefined, form: undefined }, { idx: nextIdx++, name: 'Zzzmon', form: '', ivAvg: 90, great: { evolvesTo: 'Zzzevo' } },
    mon('Nihilego', [1, 1, 1]), mon('Unown', [4, 4, 4], { form: 'A' }), mon('Kirlia', [9, 9, 9], { dex: null })
  ];
  [300, 5, 0, NaN].forEach(t => suite('odd roster, target ' + t, roster, t));
  const s = suite('odd roster', roster, 3);
  if (s) check('odd roster: unknown species do not merge into one group', Object.keys(s.c.groups).filter(k => /^(mystery|other unknown)_/.test(k)).length === 2);
})();

// (b) a generated roster of 300
const SPECIES = ['Pikachu', 'Rattata', 'Pidgey', 'Charmander', 'Squirtle', 'Bulbasaur', 'Eevee', 'Machop', 'Gastly', 'Dratini', 'Larvitar', 'Magikarp', 'Zubat', 'Weedle', 'Kirlia', 'Mewtwo', 'Nihilego', 'Unown', 'Snorunt', 'Slowpoke', 'Beldum', 'Furfrou', 'Vivillon', 'Sawsbuck'];
function generated(n, o) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const iv = () => Math.floor(rand() * 16);
    const p = mon(SPECIES[Math.floor(rand() * SPECIES.length)], [iv(), iv(), iv()], {});
    const r = rand();
    if (r < 0.04) p.lucky = true; else if (r < 0.06) p.shiny = true; else if (r < 0.09) p.costume = true; else if (r < 0.11) p.background = true; else if (r < 0.13) p.favorite = true; else if (r < 0.14) p.shadowPurified = '1';
    if (rand() < 0.1) p.form = ['Alolan', 'Galarian', 'Normal', 'A', 'B'][Math.floor(rand() * 5)];
    Object.assign(p, o && o(p, i));
    out.push(p);
  }
  return out;
}
(function realistic() {
  const roster = generated(300);
  [300, 250, 100, 10].forEach(t => suite('300 roster, target ' + t, roster, t));
})();

// hard locks versus the target: the target cannot be reached, nothing may throw, and no hard lock may be cut
(function hardVersusTarget() {
  const roster = generated(300, (p, i) => (i < 150 ? { lucky: true } : { lucky: false, shiny: false, favorite: false, costume: false, background: false, shadowPurified: '0' }));
  const s = suite('hard-lock roster', roster, 100);
  if (s) {
    const hardN = roster.filter(p => s.ctx.keepFull(p, s.c).hard.length).length;
    check('hard locks are never cut', roster.every(p => !s.ctx.keepFull(p, s.c).hard.length || !s.fl.set.has(p.idx)));
    check('cut count is the free Pokemon, capped by overBy', s.fl.taken === Math.min(s.fl.overBy, roster.length - hardN), JSON.stringify({ taken: s.fl.taken, hardN }));
  }
})();

// only soft keeps remain: the target is reached
(function softOnly() {
  const roster = generated(120, () => ({ lucky: false, shiny: false, favorite: false, costume: false, background: false, shadowPurified: '0', form: '', name: 'Pikachu', dex: 25, atkIV: 14, defIV: 14, staIV: 14, ivAvg: 93.3, ivMeasured: true, great: { rankPct: 40 }, cp: 1500 }));
  roster.forEach((p, i) => { const sta = 11 + (i % 3); p.dex = 1 + (i % 60); p.name = 'Mon' + p.dex; p.atkIV = 15; p.defIV = 15; p.staIV = sta; p.ivAvg = (30 + sta) / 45 * 100; });   // IV 91-98%: soft keeps, none a 15/15/15
  const s = suite('soft-only roster', roster, 40);
  if (s) {
    check('soft-only roster: every Pokemon has a soft keep and no hard one', roster.every(p => { const f = s.ctx.keepFull(p, s.c); return f.soft.length && !f.hard.length; }));
    check('soft-only roster: floatCut reaches the target', s.fl.overBy === 80 && s.fl.taken === 80, JSON.stringify({ taken: s.fl.taken, overBy: s.fl.overBy }));
  }
  const ten = Array.from({ length: 10 }, () => mon('Pikachu', [1, 1, 1], { costume: true }));
  const t = suite('ten costume Pikachu', ten, 3);
  if (t) check('ten costume Pikachu: target reached', t.fl.taken === 7, String(t.fl && t.fl.taken));
})();

if (failures.length) { console.error('FAIL ' + failures.length + ' (' + pass + ' passed)\n' + failures.join('\n')); process.exit(1); }
console.log('test_robustness: ' + pass + ' checks passed');
