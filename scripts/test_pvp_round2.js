#!/usr/bin/env node
/**
 * test_pvp_round2.js — the second PvP re-audit fixes: C1 Great/Ultra top-percent gate in gradeMeets, C2 isPvpWorthy through the grade
 * (and a Little tier), C3 tier-only cup rows read as "moves unknown" (the importer half is in test_pvp_round2.py), C4 cupAllows tests
 * the evolution target of the cup's own league, C5 the Master bonus in cutScoreRows uses the evolved form and shadow flag.
 * Methods are extracted from the shipped Scout Dashboard.dc.html and run against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_round2.js            (PVP_ROUND2_SRC=<file> runs it against another copy of the page source)
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(process.env.PVP_ROUND2_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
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
function makeCtx(extra, withGrade = true) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50 }, _rmemo: (tag, o, k, fn) => fn() };
  ['keepRules', 'gradeLimits', 'gradeBaseFor', 'gradeStanding', '_gradeStandingRaw', 'pvpCapOf', 'atCap', 'pvpFormName', 'freshRank', '_freshRankRaw',
    'pvpAssess', '_pvpAssessRaw', 'moveKey', 'masterFormFor', 'cupAllows', 'cupAllowsSpecies', 'isPvpWorthy', 'cutScoreRows', 'tagDefs', 'tagGroups']
    .concat(withGrade ? ['gradeMeets'] : []).forEach(n => { ctx[n] = method(n).bind(ctx); });
  Object.assign(ctx, {
    needsAppraisal: () => false, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true, needsEliteTM: () => false,
    inBand: () => true, memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null,
    evoChainNames: p => ({ Dratini: ['Dratini', 'Dragonair', 'Dragonite'] }[p.name] || [p.name]),
    typeOf: p => (m.speciesInfo(p.name, p.form) || { types: [] }).types.join(' / ')
  }, extra || {});
  return ctx;
}
const mon = (name, ivs, o) => ({ idx: name + ivs.join(''), name, dex: m.resolveDexByName(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400,
  great: { rankPct: 99, evolvesTo: name }, ultra: { rankPct: 99, evolvesTo: name }, ...o });
const rankOf = (name, ivs, lk, sh) => m.rankPctForLeague(m.BASE_STATS[m.resolveDexByName(name)], ivs, lk, !!sh);
function bestSpread(name, lk) {
  let best = null;
  for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = rankOf(name, [a, d, s], lk); if (!best || r > best.r) best = { r, ivs: [a, d, s] }; }
  return best;
}
const withRanks = (name, ivs, o) => mon(name, ivs, { great: { rankPct: rankOf(name, ivs, 'great'), evolvesTo: name }, ultra: { rankPct: rankOf(name, ivs, 'ultra'), evolvesTo: name }, ...o });

// ---- C1: Great / Ultra top-percent gate ---------------------------------------------------------------------------
{
  const ctx = makeCtx();
  const altaria = withRanks('Altaria', [0, 0, 0]), reg = withRanks('Registeel', [0, 0, 0]);
  t.ok('C1 fixture: 0/0/0 Altaria is over the 95% bar but not in the top 10%', altaria.great.rankPct > 96 && ctx.gradeStanding(altaria, 'great').topPct > 10, ctx.gradeStanding(altaria, 'great'));
  t.ok('C1 a 0/0/0 Altaria does not meet Excellent in Great League', !ctx.gradeMeets(altaria, 'great', 'S', 'excellent', true));
  t.ok('C1 a 0/0/0 Registeel does not meet Excellent in Great League', !ctx.gradeMeets(reg, 'great', 'A', 'excellent', true));
  t.ok('C1 nor in Ultra League', !ctx.gradeMeets(reg, 'ultra', 'S', 'excellent', true));
  t.ok('C1 the keep logic (no strict flag) judges grades as before: the 0/0/0 Altaria still meets the rank limit', ctx.gradeMeets(altaria, 'great', 'S', 'excellent') === true);
  [['Altaria', 'great', 'S'], ['Registeel', 'great', 'A'], ['Registeel', 'ultra', 'S']].forEach(([n, lk, tier]) => {
    const b = bestSpread(n, lk);
    t.ok(`C1 the rank-1 ${n} still meets Excellent and Top in ${lk}`, ctx.gradeMeets(withRanks(n, b.ivs), lk, tier, 'excellent', true) && ctx.gradeMeets(withRanks(n, b.ivs), lk, tier, 'top', true), b);
  });
  const members = (roster, key) => { ctx.effectiveRosterForMatch = () => roster; ctx._tagCache = null; return ctx.tagGroups().find(g => g.key === key).members.map(p => p.idx); };
  const best = withRanks('Altaria', bestSpread('Altaria', 'great').ivs);
  const gl = 'GL-' + m.pvpTierFor('Altaria', false, 'great', '').tier;
  t.eq('C1 the ' + gl + ' tag holds the rank-1 Altaria', members([best], gl), [best.idx]);
  t.eq('C1 and not the 0/0/0 one', members([altaria], gl), []);
  const rbest = withRanks('Registeel', bestSpread('Registeel', 'ultra').ivs);
  const ul = 'UL-' + m.pvpTierFor('Registeel', false, 'ultra', '').tier;
  t.eq('C1 the ' + ul + ' tag holds the rank-1 Registeel', members([rbest], ul), [rbest.idx]);
  t.eq('C1 and not the 0/0/0 one in Ultra', members([reg], ul), []);
  t.eq('C1 nor in the Great tag', members([reg], 'GL-' + m.pvpTierFor('Registeel', false, 'great', '').tier), []);
}

// ---- C2: isPvpWorthy -------------------------------------------------------------------------------------------
{
  const ctx = makeCtx();
  const solo = o => ({ ultra: null, little: null, ...o });
  const zero = withRanks('Altaria', [0, 0, 0], solo());
  t.ok('C2 a 0/0/0 Altaria is not PvP ready', !ctx.isPvpWorthy(zero));
  t.ok('C2 the rank-1 Altaria is', ctx.isPvpWorthy(withRanks('Altaria', bestSpread('Altaria', 'great').ivs, solo())));
  t.ok('C2 without gradeMeets (the roster test context) the flat 90 bar stays', makeCtx({}, false).isPvpWorthy(zero) === true);
  const lm = (n, ivs) => mon(n, ivs, { great: null, ultra: null, cp: 500, little: { rankPct: rankOf(n, ivs, 'little'), evolvesTo: n } });
  t.ok('C2 fixture: Pidgey has no Little tier', m.pvpTierFor('Pidgey', false, 'little', '') === null);
  t.ok('C2 a Pidgey 0/15/15 is not PvP ready', !ctx.isPvpWorthy(lm('Pidgey', [0, 15, 15])));
  const lname = Object.keys(m.PVP_TIER_LITTLE).map(k => k.charAt(0).toUpperCase() + k.slice(1)).find(n => m.resolveDexByName(n) != null && m.pvpTierFor(n, false, 'little', ''));
  t.ok('C2 fixture: a species with a Little tier exists', !!lname, lname);
  t.ok('C2 its rank-1 copy is PvP ready', ctx.isPvpWorthy(lm(lname, bestSpread(lname, 'little').ivs)), lname);
}

// ---- C3 (app half): a tier-only cup row means "moves unknown", not "moves missing" ---------------------------------------
{
  m.PVP_CUP_TABLES['t@1500'] = { azumarill: { score: 80, tier: 'A' }, medicham: { score: 85, tier: 'S', moves: 'counter|ice punch|psychic' } };
  const ctx = makeCtx();
  const a = ctx.pvpAssess(mon('Azumarill', [0, 15, 15], { quickMove: 'bubble', chargeMove: 'ice beam' }), 'great', 'cup:t@1500');
  t.ok('C3 a row with a tier but no moves is movesOk null', !!a && a.tier === 'A' && a.movesOk === null && a.missing.length === 0, a);
  t.ok('C3 a row with moves still reports the missing ones', ctx.pvpAssess(mon('Medicham', [0, 15, 15], { quickMove: 'counter' }), 'great', 'cup:t@1500').movesOk === false);
  t.eq('C3 no matchups for a tier-only row', m.pvpMatchupsFor('Azumarill', false, 'cup:t@1500', ''), null);
  delete m.PVP_CUP_TABLES['t@1500'];
}

// ---- C4: cupAllows checks the cup's own league only ------------------------------------------------------------------
{
  const ctx = makeCtx();
  const dratini = mon('Dratini', [0, 15, 15], { great: { rankPct: 97, evolvesTo: 'Dragonair' }, ultra: { rankPct: 97, evolvesTo: 'Dragonite' } });
  t.ok('C4 a Dratini ranked as Dragonair is fine in a Great cup that bans Dragonite', ctx.cupAllows({ ban: ['dragonite'], lk: 'great' }, dratini));
  t.ok('C4 a cup with no league is read as Great', ctx.cupAllows({ ban: ['dragonite'] }, dratini));
  t.ok('C4 the same ban in an Ultra cup rejects it (its Ultra target is Dragonite)', !ctx.cupAllows({ ban: ['dragonite'], lk: 'ultra' }, dratini));
  t.ok('C4 a Great cup that bans Dragonair still rejects it', !ctx.cupAllows({ ban: ['dragonair'], lk: 'great' }, dratini));
  t.ok('C4 the species itself is still checked', !ctx.cupAllows({ ban: ['dratini'], lk: 'great' }, dratini));
  t.ok('C4 the signature is unchanged', /^  cupAllows\(cup, p\) \{/m.test(SRC));
  t.ok('C4 the feed cups carry their league', /\{ \.\.\.l\.cup, lk: league \}/.test(SRC));
}

// ---- C5: the Master bonus judges the evolved form with the shadow flag --------------------------------------------------
{
  const calls = [];
  const spy = Object.create(m);
  spy.pvpTierFor = (...a) => { calls.push(a); return m.pvpTierFor(...a); };
  const row = p => {
    const ctx = makeCtx({ mechanics: spy, bestRank: () => 0, raidProfile: () => null, attackerCeilingOf: () => null, typesOf: () => [], hasRaidRole: () => false,
      movesetDataNote: () => '', sizeProtected: () => false, tagKeepReason: () => null, megaTagFor: () => null, leagueBestFor: () => [], keeperOverrideOf: () => null,
      keepFull: () => ({ hard: [], all: [] }), isPurified: () => false, keepKey: () => 'k', masterRankFor: () => ({ rankPct: 100 }) });
    const c = { groups: { k: [p] }, typeBest: { r: {}, s: {} } };
    return ctx.cutScoreRows([p], c)[0];
  };
  const r1 = row(mon('Dratini', [15, 15, 15], { cp: 300, ivAvg: 100 }));
  t.ok('C5 a hundo Dratini gets the Master bonus as Dragonite', /Master tier/.test(r1.reason), r1.reason);
  calls.length = 0;
  row(mon('Dragonite', [15, 15, 15], { shadow: true, ivAvg: 100 }));
  t.ok('C5 a shadow copy asks for the shadow tier', calls.some(c => c[0] === 'Dragonite' && c[1] === true && c[2] === 'master'), calls.map(c => c.join('/')));
}

t.exit();
