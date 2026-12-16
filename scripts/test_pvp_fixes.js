#!/usr/bin/env node
/**
 * test_pvp_fixes.js — the PvP tag / tier / form-key / move-name / cup / level-cap fixes (P1, P3, P4, P5, P6; P2 is in
 * test_pvp_fixes.py). Methods are extracted from the shipped Scout Dashboard.dc.html and run against the real
 * pokemon-mechanics.js tables; nothing is reimplemented.
 *   node scripts/test_pvp_fixes.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const REPO = path.dirname(__dirname);
const SRC = fs.readFileSync(path.join(REPO, 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();

function method(name) {
  const re = new RegExp('^  ' + name.replace(/[$]/g, '\\$') + '\\(([^)]*)\\) \\{', 'm');
  const mt = re.exec(SRC);
  if (!mt) throw new Error('method not found in source: ' + name);
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}

// A Gengar that is Great League tier A (the shipped table has it B until the rank-based tiers are regenerated); the rest is real.
const mech = Object.create(m);
mech.pvpTierFor = (name, sh, lk, form) => (String(name).toLowerCase() === 'gengar' && lk === 'great') ? { score: 80, tier: 'A' } : m.pvpTierFor(name, sh, lk, form);

function makeCtx(extra) {
  const ctx = { mechanics: mech, state: { pvpMaxLevel: 50 }, _rmemo: (tag, o, k, fn) => fn() };
  ['keepRules', 'gradeLimits', 'gradeBaseFor', 'gradeStanding', '_gradeStandingRaw', 'gradeMeets', 'pvpCapOf', 'atCap', 'pvpFormName',
    'freshRank', '_freshRankRaw', 'pvpAssess', '_pvpAssessRaw', 'moveKey', 'tagDefs', 'tagGroups', 'masterFormFor', 'cupAllows', 'cupAllowsSpecies', 'isPvpWorthy']
    .forEach(n => { ctx[n] = method(n).bind(ctx); });
  Object.assign(ctx, {
    needsAppraisal: () => false, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true, inBand: () => true,
    needsEliteTM: () => false, memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null,
    evoChainNames: p => ({ Beldum: ['Beldum', 'Metang', 'Metagross'], Gible: ['Gible', 'Gabite', 'Garchomp'] }[p.name] || [p.name]),
    typeOf: p => (m.speciesInfo(p.name, p.form) || { types: [] }).types.join(' / ')
  }, extra || {});
  return ctx;
}
const mon = (name, ivs, o) => {
  const dex = m.resolveDexByName(name);
  return { idx: name + ivs.join(''), name, dex, atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, great: { rankPct: 99, evolvesTo: name }, ultra: { rankPct: 99, evolvesTo: name }, ...o };
};
const groupOf = (ctx, roster, key) => { ctx.effectiveRosterForMatch = () => roster; ctx._tagCache = null; return ctx.tagGroups().find(g => g.key === key).members.map(p => p.idx); };

// ---- P1: tags gate on the Excellent grade, not the flat 90 bar -------------------------------------------------------
{
  const ctx = makeCtx();
  const best = mon('Gengar', [0, 13, 13]), zero = mon('Gengar', [0, 0, 0]);
  t.ok('P1 the real keepRules still carries the flat bar (other callers use it)', ctx.keepRules().pvpReady.rank === 90 && ctx.keepRules().readyTierRank === 1);
  t.ok('P1 a rank-1 Gengar meets Excellent', ctx.gradeMeets(best, 'great', 'A', 'excellent'));
  t.ok('P1 a 0/0/0 Gengar does not', !ctx.gradeMeets(zero, 'great', 'A', 'excellent'));
  const roster = [best, zero];
  t.eq('P1 GL-A holds the rank-1 Gengar only', groupOf(ctx, roster, 'GL-A'), [best.idx]);
  t.eq('P1 GL-S holds neither', groupOf(ctx, roster, 'GL-S'), []);
  // A copy over the old flat 90 bar but under the S-tier-lenient and standard Excellent bars is not tagged.
  const mid = mon('Gengar', [6, 10, 11]);
  const st = ctx.gradeStanding(mid, 'great');
  t.ok('P1 fixture: the middling copy is between 90 and the Excellent bar', st.rank >= 90 && st.rank < ctx.gradeLimits('A').excellent, st);
  t.eq('P1 a 90%+ copy under Excellent is not tagged', groupOf(ctx, [mid], 'GL-A'), []);
  t.ok('P1 isPvpWorthy still reads the tier bar A (B-tier species are soft keeps only)', ctx.isPvpWorthy(Object.assign(mon('Gengar', [0, 13, 13]), {})) === true);
  const bTier = Object.create(mech); bTier.pvpTierFor = () => ({ score: 60, tier: 'B' });
  const cB = makeCtx({ mechanics: bTier });
  t.eq('P1 a tier B species is in no S/A tag even with a perfect spread', groupOf(cB, [best], 'GL-A').concat(groupOf(cB, [best], 'GL-S')), []);
  t.ok('P1 and is not PvP ready (readyTierRank is A)', !cB.isPvpWorthy(best));
}

// ---- P6: Master League tags use the evolved form; per-Pokemon level cap ---------------------------------------------
{
  const ctx = makeCtx();
  const beldum = mon('Beldum', [15, 15, 15], { cp: 200 }), gible = mon('Gible', [15, 15, 15], { cp: 200 }), badBeldum = mon('Beldum', [0, 0, 0], { cp: 200 });
  const roster = [beldum, gible, badBeldum];
  t.eq('P6 a hundo Beldum is tagged ML-S as Metagross', groupOf(ctx, roster, 'ML-S'), [beldum.idx]);
  t.eq('P6 a hundo Gible is tagged ML-A as Garchomp', groupOf(ctx, roster, 'ML-A'), [gible.idx]);
  t.eq('P6 a 0/0/0 Beldum is not tagged', groupOf(ctx, [badBeldum], 'ML-S'), []);
  t.eq('P6 masterFormFor names the evolved form', ctx.masterFormFor(beldum).name, 'Metagross');

  ctx.state.pvpMaxLevel = 40;
  t.eq('P6 the cap is the Settings one by default', ctx.pvpCapOf(gible), 40);
  t.eq('P6 a best buddy ranks at level 51', ctx.pvpCapOf({ bestBuddy: true }), 51);
  const seen = [];
  const spy = Object.create(m);
  spy.spreadStanding = (...a) => { seen.push(m.getPvpMaxLevel()); return m.spreadStanding(...a); };
  const cs = makeCtx({ mechanics: spy });
  cs.state.pvpMaxLevel = 40;
  cs.gradeStanding(mon('Gengar', [0, 13, 13]), 'great');
  cs.gradeStanding(mon('Gengar', [0, 13, 12], { bestBuddy: true }), 'great');
  t.eq('P6 the rank call runs at 40 for a normal copy and 51 for a best buddy', seen, [40, 51]);
  t.eq('P6 the global cap is restored after each call', m.getPvpMaxLevel(), 50);
  const base = m.BASE_STATS[m.resolveDexByName('Metagross')];
  const p50 = m.withPvpMaxLevel(50, () => m.bestStatProductUnderCap(base, Infinity, false)), p51 = m.withPvpMaxLevel(51, () => m.bestStatProductUnderCap(base, Infinity, false));
  t.ok('P6 withPvpMaxLevel changes the product for the call only', p51 > p50 && m.getPvpMaxLevel() === 50);
  try { m.withPvpMaxLevel(51, () => { throw new Error('x'); }); } catch (e) { /* expected */ }
  t.eq('P6 the cap is restored even when the call throws', m.getPvpMaxLevel(), 50);
}

// ---- P5: cups with no table, and the evolution target in the cup check ---------------------------------------------
{
  const cup = { ban: ['medicham'] };
  const ctx = makeCtx();
  const meditite = mon('Meditite', [0, 14, 14], { great: { rankPct: 97, evolvesTo: 'Medicham' } });
  t.ok('P5 a Meditite whose rank is Medicham\'s is out of a cup that bans Medicham', !ctx.cupAllows(cup, meditite));
  t.ok('P5 the same Meditite is fine when its rank is its own', ctx.cupAllows(cup, mon('Meditite', [0, 14, 14])));
  t.ok('P5 Medicham itself is banned', !ctx.cupAllows(cup, mon('Medicham', [0, 14, 14])));
  t.ok('P5 Swablu follows Altaria', !ctx.cupAllows({ ban: ['altaria'] }, mon('Swablu', [1, 14, 14], { great: { rankPct: 96, evolvesTo: 'Altaria' } })));
  t.ok('P5 no cup allows everything', ctx.cupAllows(null, meditite));

  const season = tableKey => ({ league: 'great', name: 'Holiday Cup', cup: { ban: [] }, rawCup: { x: 1 }, tableKey });
  const noTable = makeCtx({ seasonLeague: () => season(null) }).tagDefs().find(d => d.key === 'SEASON');
  t.ok('P5 a cup with no PvPoke table says it uses open Great League tiers', /open Great League tiers, no cup data/.test(noTable.title), noTable.title);
  const withTable = makeCtx({ seasonLeague: () => season('cup:mega@1500') }).tagDefs().find(d => d.key === 'SEASON');
  t.ok('P5 a cup with a table does not', !/no cup data/.test(withTable.title), withTable.title);
}

// ---- P3: form keys ------------------------------------------------------------------------------------------------
{
  const tier = (n, f, lk, sh) => { const r = m.pvpTierFor(n, !!sh, lk || 'great', f); return r && r.tier; };
  [['Thundurus', ''], ['Thundurus', 'Incarnate'], ['Tornadus', ''], ['Tornadus', 'incarnate'], ['Landorus', ''], ['Landorus', 'Incarnate'], ['Aegislash', ''], ['Aegislash', 'Shield'],
    ['Darmanitan', 'Galarian Standard'], ['Darmanitan', 'Galarian'], ['Darmanitan', '']].forEach(([n, f]) =>
    t.ok(`P3 ${n} / "${f}" resolves in Great League`, tier(n, f) != null, m.pvpTierFor(n, false, 'great', f)));
  t.ok('P3 Giratina Altered / "" resolve in Ultra League', tier('Giratina', 'Altered', 'ultra') != null && tier('Giratina', '', 'ultra') != null);
  t.ok('P3 Galarian Darmanitan is its own row, not standard', tier('Darmanitan', 'Galarian') === tier('Darmanitan', 'Galarian Standard') &&
    m.pvpTierFor('Darmanitan', false, 'great', 'Galarian').score === m.PVP_TIER_GREAT.darmanitan_galarian_standard.score);
  const z10 = m.PVP_TIER_GREAT.zygarde_10, z = m.PVP_TIER_GREAT.zygarde;
  t.ok('P3 fixture: Zygarde and Zygarde 10% differ in the table', z10 && z && z10.score !== z.score);
  ['10%', '10', 'Ten Percent'].forEach(f => t.eq(`P3 Zygarde "${f}" is the 10% row`, m.pvpTierFor('Zygarde', false, 'great', f).score, z10.score));
  t.eq('P3 Zygarde with no form is the base row', m.pvpTierFor('Zygarde', false, 'great', '').score, z.score);
  t.eq('P3 Zygarde Complete does not fall back to the base row in Great League', m.pvpTierFor('Zygarde', false, 'great', 'Complete'), null);
  t.ok('P3 Zygarde Complete has its own Ultra row', m.pvpTierFor('Zygarde', false, 'ultra', 'Complete') && m.pvpTierFor('Zygarde', false, 'ultra', 'Complete').score === m.PVP_TIER_ULTRA.zygarde_complete.score);
  // Basculegion has no row in the shipped tables yet; with PvPoke's ids ("basculegion_male") every app spelling finds it.
  m.PVP_CUP_TABLES['t@1500'] = { basculegion_male: { tier: 'A', score: 80 }, basculegion_female: { tier: 'B', score: 60 } };
  t.eq('P3 Basculegion with no form resolves', m.pvpTierFor('Basculegion', false, 'cup:t@1500', '').tier, 'A');
  t.eq('P3 Basculegion Male', m.pvpTierFor('Basculegion', false, 'cup:t@1500', 'Male').tier, 'A');
  t.eq('P3 Basculegion Female', m.pvpTierFor('Basculegion', false, 'cup:t@1500', 'Female').tier, 'B');
  delete m.PVP_CUP_TABLES['t@1500'];
  // A shadow-only row must not tier a normal copy.
  const so = Object.keys(m.PVP_TIER_GREAT).filter(k => m.PVP_TIER_GREAT[k].tier == null && m.PVP_TIER_GREAT[k].shadowTier != null);
  t.ok('P3 fixture: the Great League table has shadow-only rows', so.length > 0);
  so.forEach(k => {
    const n = k.replace(/_.*/, '');
    t.ok(`P3 ${k}: a normal copy gets no tier, a Shadow copy does`, m.pvpTierFor(n, false, 'great', k.indexOf('_') > 0 ? k.slice(n.length + 1) : '') === null && m.pvpTierFor(n, true, 'great', k.indexOf('_') > 0 ? k.slice(n.length + 1) : '') !== null && m.pvpShadowOnly(n, 'great', k.indexOf('_') > 0 ? k.slice(n.length + 1) : ''));
  });
  t.ok('P3 a species with a plain row is not flagged shadow-only', !m.pvpShadowOnly('Azumarill', 'great', ''));
  t.eq('P3 a normal copy of a shadow-only species gets no moveset either', m.pvpMovesetFor('Mewtwo', false, 'great', ''), null);
}

// ---- P4: move names in the tier data ---------------------------------------------------------------------------
{
  const tabs = { great: m.PVP_TIER_GREAT, ultra: m.PVP_TIER_ULTRA, little: m.PVP_TIER_LITTLE, master: m.PVP_TIER_MASTER, mega: m.PVP_TIER_MEGA, ...Object.fromEntries(Object.entries(m.PVP_CUP_TABLES)) };
  const bad = new Map();
  Object.entries(tabs).forEach(([tn, tab]) => Object.values(tab).forEach(e => ['moves', 'shadowMoves'].forEach(f => (e[f] || '').split('|').filter(Boolean).forEach(x => { if (!m.AUTHORITATIVE_MOVES[x]) bad.set(x, (bad.get(x) || 0) + 1); }))));
  const names = [...bad.keys()];
  t.ok('P4 no "none" placeholder', !bad.has('none'));
  t.ok('P4 no Hidden Power type variants', !names.some(x => /^hidden power /.test(x)), names);
  t.ok('P4 no Techno Blast variants outside the app\'s names', !names.some(x => /^techno blast/.test(x)), names);
  t.ok('P4 no Aegislash charge placeholder', !names.some(x => /^aegislash charge/.test(x)), names);
  // What is still unresolved is a move the app's move database does not hold at all (new or mega-only "plus" moves); a new name here is a regression.
  const known = /^(plasma fists|glaive rush|pyro ball|future sight|kowtow cleave|snipe shot|yawn|dive|soak|.+ plus)$/;
  t.ok('P4 every other unresolved name is a known move missing from AUTHORITATIVE_MOVES', names.every(x => known.test(x)), names.filter(x => !known.test(x)));
  const ctx = makeCtx();
  const knows = (name, mv) => { const p = mon(name, [0, 13, 13], { quickMove: mv[0], chargeMove: mv[1], chargeMove2: mv[2] }); return ctx.pvpAssess(p, 'great'); };
  const re = m.pvpMovesetFor('Reuniclus', false, 'great', '');
  t.ok('P4 Reuniclus\'s Hidden Power resolves to the app move', re.fast === 'hidden power' || re.charged.indexOf('hidden power') >= 0, re);
  t.eq('P4 movesOk passes for a Reuniclus with exactly the recommended moves', knows('Reuniclus', [re.fast, re.charged[0], re.charged[1]]).movesOk, true);
  t.eq('P4 Aegislash\'s moveset has no placeholder and passes', knows('Aegislash', ['psycho cut', 'shadow ball', 'gyro ball']).movesOk, true);
}

t.exit();
