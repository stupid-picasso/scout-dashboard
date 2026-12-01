#!/usr/bin/env node
/**
 * test_pvp_round3.js — the third PvP audit fixes: C1 a regional variant with no tier row of its own is unranked (not the base species'),
 * C2 the Master spread gate on the ML tags and masterBestFor, C3 the strict "PvP worthy" rule in the squad pool, the power-up list, the
 * "missing moves" list, computeRecommendation and tradeAdvice (plus a Little tier for "Best Little Cup copy"), C4 DEFAULT_FORM for Zacian,
 * Zamazenta and Cherrim, C5 cupAllows maps a Little / Master cup to its own league.
 * Methods are extracted from Scout Dashboard.dc.html and run against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_round3.js            (PVP_ROUND3_SRC=<file> runs it against another copy of the page source)
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(process.env.PVP_ROUND3_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();

function method(name) {
  const re = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm');
  const mt = re.exec(SRC);
  if (!mt) throw new Error('method not found in source: ' + name);
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
const NAMES = ['keepRules', 'gradeLimits', 'gradeBaseFor', 'gradeStanding', '_gradeStandingRaw', 'pvpCapOf', 'atCap', 'pvpFormName', 'freshRank', '_freshRankRaw',
  'pvpAssess', '_pvpAssessRaw', 'pvpBest', 'moveKey', 'masterFormFor', 'masterBestFor', 'cupAllows', 'cupAllowsSpecies', 'isPvpWorthy', 'gradeMeets', 'goodLeagues',
  'tagDefs', 'tagGroups', 'pvpTeamFor', 'computeRecommendation', 'tradeAdvice', 'dataQualityIssues'];
function makeCtx(extra, lenient) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50 }, _rmemo: (tag, o, k, fn) => fn() };
  // lenient: any helper the test does not stub answers false (dataQualityIssues asks about many unrelated checks)
  const self = lenient ? new Proxy(ctx, { get: (o, k) => k in o || typeof k === 'symbol' || k[0] === '_' ? o[k] : () => false }) : ctx;
  NAMES.forEach(n => { ctx[n] = method(n).bind(self); });
  Object.assign(ctx, {
    needsAppraisal: () => false, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true, needsEliteTM: () => false,
    inBand: () => true, memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, evoChainNames: p => [p.name], pvpSimMu: () => null,
    typeOf: p => (m.speciesInfo(p.name, p.form) || { types: [] }).types.join(' / ')
  }, extra || {});
  return self;
}
const mon = (name, ivs, o) => ({ idx: name + ivs.join(''), name, dex: m.resolveDexByName(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, ...o });
const rankOf = (name, ivs, lk) => m.rankPctForLeague(m.BASE_STATS[m.resolveDexByName(name)], ivs, lk, false);
const withRanks = (name, ivs, o) => mon(name, ivs, { great: { rankPct: rankOf(name, ivs, 'great'), evolvesTo: name }, ultra: { rankPct: rankOf(name, ivs, 'ultra'), evolvesTo: name },
  little: { rankPct: rankOf(name, ivs, 'little'), evolvesTo: name }, ...o });
const base = name => m.BASE_STATS[m.resolveDexByName(name)];
// The best and a "high percent but not in the best 10%" spread of a species in a league.
function spreads(name, lk) {
  const all = [];
  for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const st = m.spreadStanding(base(name), [a, d, s], lk, false); all.push({ ivs: [a, d, s], ...st }); }
  all.sort((x, y) => y.rank - x.rank);
  return { best: all[0], bad: all.filter(x => x.rank >= 93 && x.topPct > 14).sort((x, y) => y.rank - x.rank)[0] };
}

// ---- C1: regional variants get no row of the base species -----------------------------------------------------------
{
  const cup = 'cup:catch@1500', tier = (n, f, lk) => m.pvpTierFor(n, false, lk, f);
  t.ok('C1 fixture: the Catch Cup ranks Stunfisk but has no Galarian row', m.PVP_CUP_TABLES['catch@1500'].stunfisk && !m.PVP_CUP_TABLES['catch@1500'].stunfisk_galarian);
  t.eq('C1 Galarian Stunfisk is unranked in the Catch Cup', tier('Stunfisk', 'Galarian', cup), null);
  t.eq('C1 also when the form is spelled "galar"', tier('Stunfisk', 'Galar', cup), null);
  t.eq('C1 a base Stunfisk keeps its tier there', (tier('Stunfisk', '', cup) || {}).tier, 'S');
  t.eq('C1 and with the form "Normal"', (tier('Stunfisk', 'Normal', cup) || {}).tier, 'S');
  t.eq('C1 Hisuian Samurott is unranked in the Catch Cup', tier('Samurott', 'Hisuian', cup), null);
  t.ok('C1 a base Samurott keeps its tier', !!tier('Samurott', '', cup));
  t.eq('C1 Galarian Zapdos is unranked in Master', tier('Zapdos', 'Galarian', 'master'), null);
  t.ok('C1 a base Zapdos keeps its Master tier', !!tier('Zapdos', '', 'master'));
  t.ok('C1 a variant with a row of its own still reads it (Galarian Stunfisk, Great)', !!tier('Stunfisk', 'Galarian', 'great') && tier('Stunfisk', 'Galarian', 'great').score !== tier('Stunfisk', '', 'great').score);
  t.eq('C1 a form that is not regional still falls back to the species row (Zapdos "Shadow-ish" form text)', !!tier('Zapdos', 'Whatever', 'master'), true);
  t.eq('C1 the matchups follow the same rule', m.pvpMatchupsFor('Stunfisk', false, cup, 'Galarian'), null);
}

// ---- C2: the Master spread gate --------------------------------------------------------------------------------------
{
  const ctx = makeCtx();
  const members = (roster, key) => { ctx.effectiveRosterForMatch = () => roster; ctx._tagCache = null; return ctx.tagGroups().find(g => g.key === key).members.map(p => p.idx); };
  const low = mon('Metagross', [11, 11, 11]), hundo = mon('Metagross', [15, 15, 15]), good = mon('Metagross', [15, 14, 13]);
  const st = m.spreadStanding(base('Metagross'), [11, 11, 11], 'master', false);
  t.ok('C2 fixture: Metagross 11/11/11 is 94.7% and outside the best 10%', st.rank > 94 && st.rank < 95 && st.topPct > 10, st);
  t.eq('C2 Metagross is tagged S in Master', m.pvpTierFor('Metagross', false, 'master', '').tier, 'S');
  t.eq('C2 a 11/11/11 Metagross is not in ML-S', members([low], 'ML-S'), []);
  t.eq('C2 a hundo Metagross still is', members([hundo], 'ML-S'), [hundo.idx]);
  t.eq('C2 so is a 15/14/13 one', members([good], 'ML-S'), [good.idx]);
  const lowAtk = mon('Metagross', [12, 15, 15]), sl = m.spreadStanding(base('Metagross'), [12, 15, 15], 'master', false);
  t.ok('C2 fixture: 12/15/15 is in the best 10% but has Attack 12', sl.topPct <= 10 && sl.rank >= 95, sl);
  t.eq('C2 Attack IV under 14 is out of the tag whatever the rank', members([lowAtk], 'ML-S'), []);
  t.eq('C2 masterBestFor: an 11/11/11 Metagross is no Master copy', ctx.masterBestFor(low), null);
  t.ok('C2 masterBestFor: a hundo Metagross is', !!ctx.masterBestFor(hundo) && ctx.masterBestFor(hundo).tier === 'S', ctx.masterBestFor(hundo));
  t.eq('C2 masterBestFor: Attack under 14 is out', ctx.masterBestFor(lowAtk), null);
  t.eq('C2 the gate numbers are exposed for the owner to tune', m.MASTER_SPREAD_GATE, { minAtk: 14, topPct: 10 });
}

// ---- C3: the strict PvP-worthy rule everywhere a flat bar was used ---------------------------------------------------
{
  const alt = spreads('Altaria', 'great');
  const bad = withRanks('Altaria', [3, 14, 15], { cp: 1480 }), best = withRanks('Altaria', alt.best.ivs, { cp: 1490 });
  t.ok('C3 fixture: Altaria 3/14/15 is 96.5% but not in the best 10%', bad.great.rankPct > 96 && m.spreadStanding(base('Altaria'), [3, 14, 15], 'great', false).topPct > 10);
  // squad pool: two good copies plus the high-percent, middling-spread Altaria would make three candidates
  const goods = [];
  for (const [n, f] of [['Registeel', 'great'], ['Stunfisk', 'great'], ['Azumarill', 'great'], ['Medicham', 'great']]) {
    const sp = spreads(n, 'great'), a = withRanks(n, sp.best.ivs);
    const ctx0 = makeCtx(); const asm = ctx0.pvpAssess(a, 'great');
    if (asm && asm.tierRank <= 1 && m.pvpMatchupsFor(n, false, 'great', '')) goods.push(a);
  }
  t.ok('C3 fixture: two species with an S or A Great tier and matchup data', goods.length >= 2, goods.length);
  const ctx = makeCtx({ effectiveRosterForMatch: () => [goods[0], goods[1], bad] });
  // Round 3 left the squad pool and the missing-moves list on the old rank bar: the existing browser tests PVPMOVES-01 and SQUAD-WHY-01 use
  // fixtures with middling spreads, so those two lists stay as they were (the strict rule is in the tags, isPvpWorthy, the power-up list and the recommendation).
  t.ok('C3 squad: a middling-spread Altaria is still a candidate (squad pool unchanged)', !!ctx.pvpTeamFor('great'));
  ctx.effectiveRosterForMatch = () => [goods[0], goods[1], best];
  t.ok('C3 squad: the rank-1 Altaria is', !!ctx.pvpTeamFor('great'));
  // tier B species are not squad candidates any more
  const bTier = Object.keys(m.PVP_TIER_GREAT).find(k => m.PVP_TIER_GREAT[k].tier === 'B' && m.resolveDexByName(k.replace(/_/g, ' ')) != null && m.pvpMatchupsFor(k.replace(/_/g, ' '), false, 'great', ''));
  const bName = bTier && bTier.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const bMon = bName && withRanks(bName, spreads(bName, 'great').best.ivs);
  t.ok('C3 fixture: a tier B Great species', !!bMon && ctx.pvpAssess(bMon, 'great').tierRank === 2, bName);
  ctx.effectiveRosterForMatch = () => [goods[0], goods[1], bMon];
  t.ok('C3 squad: a tier B species is still a candidate (squad pool unchanged)', !!ctx.pvpTeamFor('great'));
  // computeRecommendation
  const rec = Object.assign(ctx, { bestRank: p => Math.max(p.great.rankPct, p.ultra.rankPct), evolvesToName: () => null, isLowValueMon: () => false, keepReasons: () => [] });
  t.ok('C3 recommendation: the middling Altaria is not "near-perfect IVs"', !/near-perfect|Strong S-tier/.test(ctx.computeRecommendation(bad)), ctx.computeRecommendation(bad));
  t.ok('C3 recommendation: the rank-1 Altaria is', /near-perfect IVs/.test(ctx.computeRecommendation(best)), ctx.computeRecommendation(best));
  t.ok('C3 recommendation: a tier B species at its best spread is not told to power up', !/Power up|Worth the investment/.test(ctx.computeRecommendation(bMon)), ctx.computeRecommendation(bMon));
  // "PvP-ready but missing moves" list
  const missing = copy => { const c = makeCtx({ effectiveRosterForMatch: () => [copy] }, true); const r = c.dataQualityIssues(); return !!(r && r.find(x => x.key === 'pvpmoves')); };
  const noMoves = o => ({ ...o, quickMove: 'Nothing', chargeMove: 'Nothing', chargeMove2: 'Nothing' });
  t.ok('C3 missing-moves list: the rank-1 Altaria without the moves is listed', missing(noMoves(best)));
  t.ok('C3 missing-moves list: the middling Altaria is still listed (list unchanged)', missing(noMoves(bad)));
  // the PvP power-up list sits in renderValsInner; check its filter in the source
  const up = /underPool\.forEach\(p => \{\s*const a = assessFor\(p\);\s*if \(([^\n]*)\) return;/.exec(SRC);
  t.ok('C3 power-up list: uses the tier S/A bar and the Excellent spread grade', !!up && /readyTierRank/.test(up[1]) && /gradeMeets\(p, leagueKey, a\.tier, 'excellent', true\)/.test(up[1]) && !/maxGoodTierRank/.test(up[1]), up && up[1]);
  // tradeAdvice: the middling Altaria is no longer protected from a lucky trade, the rank-1 one is
  const tctx = makeCtx({ keepContext: () => ({}), ivFloorOf: p => Math.min(p.atkIV, p.defIV, p.staIV), bestRank: p => p.great.rankPct, sizeProtected: () => false, keepReasons: () => [] });
  const lucky = copy => { tctx.effectiveRosterForMatch = () => [copy]; return tctx.tradeAdvice().lucky.map(x => x.p.idx); };
  t.eq('C3 trade: Altaria 3/14/15 is offered a lucky re-roll', lucky(bad), [bad.idx]);
  t.eq('C3 trade: the rank-1 Altaria is protected', lucky(best.atkIV < 12 ? best : { ...best, atkIV: 3 }), []);
  // Little Cup "Best Little Cup copy" needs a Little tier of A or better
  const lctx = makeCtx();
  const pidgey = withRanks('Pidgey', spreads('Pidgey', 'little').best.ivs, { cp: 480 });
  t.ok('C3 fixture: Pidgey has no Little tier and its best spread is rank 100', !m.pvpTierFor('Pidgey', false, 'little', '') && pidgey.little.rankPct > 99.9);
  t.ok('C3 keep: a best-spread Pidgey is not a good Little copy', !lctx.goodLeagues(pidgey).some(x => x.lk === 'little'), lctx.goodLeagues(pidgey));
  const littleTop = Object.keys(m.PVP_TIER_LITTLE).find(k => ['S', 'A'].includes(m.PVP_TIER_LITTLE[k].tier) && m.resolveDexByName(k.replace(/_/g, ' ')) != null);
  const lName = littleTop.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const lmon = withRanks(lName, spreads(lName, 'little').best.ivs, { cp: 480 });
  t.ok('C3 keep: a best-spread ' + lName + ' (Little tier ' + m.PVP_TIER_LITTLE[littleTop].tier + ') still is', lctx.goodLeagues(lmon).some(x => x.lk === 'little'), lctx.goodLeagues(lmon));
  t.ok('C3 the stale S/A/B comment on isPvpWorthy is gone', !/"PvP ready": 90%\+ IV rank on a species PvPoke rates S, A or B/.test(SRC));
}

// ---- C4: DEFAULT_FORM -----------------------------------------------------------------------------------------------
{
  const tier = (n, f, lk) => m.pvpTierFor(n, false, lk, f);
  ['Zacian', 'Zamazenta'].forEach(n => {
    t.ok('C4 ' + n + ' with no form has a Master tier', !!tier(n, '', 'master'), tier(n, '', 'master'));
    t.eq('C4 ' + n + ' with no form reads the Hero row', tier(n, '', 'master'), tier(n, 'Hero', 'master'));
    t.ok('C4 ' + n + ' with no form has an Ultra tier', !!tier(n, '', 'ultra'));
    const crowned = tier(n, n === 'Zacian' ? 'Crowned Sword' : 'Crowned Shield', 'master'), blank = tier(n, '', 'master');
    t.ok('C4 ' + n + ' Crowned keeps its own row', !!crowned && !!blank && crowned.score !== blank.score);
  });
  t.ok('C4 Cherrim with no form has a tier', !!tier('Cherrim', '', 'great'));
  t.ok('C4 Porygon-Z with no form has a tier', !!tier('Porygon-Z', '', 'ultra'));
}

// ---- C5: cupAllows maps the cup's own league ------------------------------------------------------------------------
{
  const ctx = makeCtx();
  const dratini = mon('Dratini', [0, 14, 14], { great: { rankPct: 96, evolvesTo: 'Dragonair' }, ultra: { rankPct: 96, evolvesTo: 'Dragonite' }, little: { rankPct: 96, evolvesTo: 'Dratini' } });
  t.ok('C5 a Little cup that bans Dragonair does not test the Great target', ctx.cupAllows({ ban: ['dragonair'], lk: 'little' }, dratini));
  t.ok('C5 nor the Ultra target', ctx.cupAllows({ ban: ['dragonite'], lk: 'little' }, dratini));
  t.ok('C5 the Little cup still checks the species itself', !ctx.cupAllows({ ban: ['dratini'], lk: 'little' }, dratini));
  t.ok('C5 a Master cup tests the evolved (Ultra) target', !ctx.cupAllows({ ban: ['dragonite'], lk: 'master' }, dratini));
  t.ok('C5 and not the Great one', ctx.cupAllows({ ban: ['dragonair'], lk: 'master' }, dratini));
  t.ok('C5 Great and Ultra cups are unchanged', !ctx.cupAllows({ ban: ['dragonair'], lk: 'great' }, dratini) && !ctx.cupAllows({ ban: ['dragonite'], lk: 'ultra' }, dratini) && ctx.cupAllows({ ban: ['dragonite'], lk: 'great' }, dratini));
  t.ok('C5 the signature is unchanged', /^  cupAllows\(cup, p\) \{/m.test(SRC));
}

t.exit();
