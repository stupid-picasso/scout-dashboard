#!/usr/bin/env node
/**
 * test_round6_pvp.js — round 6 PvP gaps: the "What to build" / "Slots with no keeper" rows ask the tags' strict spread check before READY / DECENT,
 * the Master rows judge a copy as its best evolved form with the Master spread gate (a Beldum 15/15/15 is a Metagross in waiting), the squad looks an
 * Alolan copy up as the Alolan form, 'Alolan' / 'alola' / 'Alola' all reach the same base stats, a regional copy is not offered a Mega, "PvP ready" uses the
 * tags' Excellent bar in Little Cup, and a missing move no TM teaches says 'needs a move'.
 * The squad drops only clear junk (worst 10% of spreads); middling spreads stay in, which test_pvp_round3.js C3 and test_pvp_round4.js D1/D7 pin.
 * Methods are extracted from Scout Dashboard.dc.html and run on synthetic rosters against the real pokemon-mechanics.js tables.
 *   node scripts/test_round6_pvp.js            (ROUND6_PVP_SRC=<file> runs it against another copy of the page source)
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(process.env.ROUND6_PVP_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();

function method(name) {
  const re = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm');
  const mt = re.exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
const NAMES = ['keepRules', 'gradeLimits', 'gradeBaseFor', 'gradeStanding', '_gradeStandingRaw', 'pvpCapOf', 'atCap', 'pvpFormName', 'freshRank', '_freshRankRaw',
  'pvpAssess', '_pvpAssessRaw', 'moveKey', 'masterFormFor', 'masterBestFor', 'isPvpWorthy', 'gradeMeets', 'pvpTeamFor', 'leagueTopSpecies', 'cupBuildRows',
  'slotGapRows', 'megaReadyData', 'squashPvpId', 'dexFromPvpokeId', 'tmNeedNote', 'moveNotLearnable', 'needsEliteTM', '_needsEliteTMRaw', 'pvpBest', 'goodLeagues'];
function makeCtx(roster, extra, mech) {
  const ctx = { mechanics: mech || m, state: { pvpMaxLevel: 50, roster }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true,
    inBand: () => true, memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, pvpSimMu: () => null, evoInfoFor: () => null, evalLevelOf: () => ({ level: null }),
    evoChainNames: p => (ctx.chains || {})[p.name] || [p.name], makeSpriteRefByDex: dex => 'sprite' + dex, cupAllows: () => true, megaEvolveInfoFor: () => null
  }, extra || {});
  return ctx;
}
const dexOf = n => m.resolveDexByName(n);
const mon = (name, ivs, o) => ({ idx: name + (o && o.form || '') + ivs.join('/'), name, dex: dexOf(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, ...o });
const baseOf = (name, form) => (form && m.BASE_STATS_BY_FORM[dexOf(name) + '_' + m.formBaseKey(form)]) || m.BASE_STATS[dexOf(name)];
const rankOf = (name, ivs, lk, form) => m.rankPctForLeague(baseOf(name, form), ivs, lk, false);
const withRanks = (name, ivs, o) => mon(name, ivs, { great: { rankPct: rankOf(name, ivs, 'great', o && o.form), evolvesTo: name }, ultra: { rankPct: rankOf(name, ivs, 'ultra', o && o.form), evolvesTo: name },
  little: { rankPct: rankOf(name, ivs, 'little', o && o.form), evolvesTo: name }, ...o });
const bestIvs = (name, lk, form) => { let b = null; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = rankOf(name, [a, d, s], lk, form); if (!b || r > b.r) b = { ivs: [a, d, s], r }; } return b.ivs; };
const rowOf = (rows, name) => rows.find(r => r.name === name);

// ---- 1: READY / DECENT need the strict spread check ---------------------------------------------------------------------------------------
{
  const alt = withRanks('Altaria', [14, 0, 1], { cp: 1490 });
  const st = m.spreadStanding(m.BASE_STATS[dexOf('Altaria')], [14, 0, 1], 'great', false);
  t.ok('1 fixture: Altaria 14/0/1 is ~90% rank and not in the best 10% of spreads', st.rank >= 90 && st.topPct > 10, st);
  const ctx = makeCtx([alt]);
  t.ok('1 fixture: isPvpWorthy says no', ctx.isPvpWorthy(alt) === false);
  const rows = ctx.cupBuildRows('great', null, 'great', 1500, false);
  const r = rowOf(rows, 'Altaria');
  t.ok('1 fixture: Altaria is a Great top-10 species', !!r);
  t.ok('1 cupBuildRows: a 90% rank on a middling spread is WEAK, not READY', !!r && r.status === 'WEAK' && /not a top spread/.test(r.detail), r && [r.status, r.detail]);
  const gap = ctx.slotGapRows().find(g => g.league === 'great');
  const gr = gap && gap.rows.find(x => x.name === 'Altaria');
  t.ok('1 slotGapRows: it shows as a gap (WEAK) instead of vanishing as READY', !!gr && gr.status === 'WEAK', gr && gr.status);
  // control: the best spread is still READY
  const good = withRanks('Altaria', bestIvs('Altaria', 'great'), { cp: 1490 });
  const gr2 = rowOf(makeCtx([good]).cupBuildRows('great', null, 'great', 1500, false), 'Altaria');
  t.ok('1 control: the best Altaria spread is still READY', !!gr2 && gr2.status === 'READY', gr2 && gr2.status);
  // DECENT (80-90%) on a middling spread is WEAK too
  let dec = null;
  for (let a = 0; a < 16 && !dec; a++) for (let d = 0; d < 16 && !dec; d++) for (let s = 0; s < 16 && !dec; s++) {
    const rk = rankOf('Altaria', [a, d, s], 'great');
    if (rk >= 80 && rk < 90) { const c = withRanks('Altaria', [a, d, s], { cp: 1490 }); if (makeCtx([c]).gradeMeets(c, 'great', 'S', 'excellent', true) === false) dec = c; }
  }
  const dr = dec && rowOf(makeCtx([dec]).cupBuildRows('great', null, 'great', 1500, false), 'Altaria');
  t.ok('1 an 80-90% copy that is not a top spread is WEAK, not DECENT', !!dr && dr.status === 'WEAK', dr && [dec.atkIV, dec.defIV, dec.staIV, dr.status]);
  // with no gradeMeets around (a stub) the old behaviour stays
  const stub = makeCtx([alt], { gradeMeets: undefined });
  t.eq('1 without the strict check the row is as before (READY)', rowOf(stub.cupBuildRows('great', null, 'great', 1500, false), 'Altaria').status, 'READY');
}

// ---- 2: the squad drops junk spreads, keeps middling ones ---------------------------------------------------------------------------------
{
  const junk = [['Mimikyu', [15, 1, 2]], ['Cramorant', [15, 1, 2]], ['Corviknight', [14, 1, 1]]].map(([n, v]) => withRanks(n, v, { cp: 1490 }));
  const ctx = makeCtx(junk);
  t.ok('2 fixture: the three are 90%+ rank Great candidates on tier alone, in the worst 10% of spreads', junk.every(p => { const a = ctx.pvpAssess(p, 'great'); const st = ctx.gradeStanding(p, 'great'); return a && a.tierRank <= 2 && a.rank >= 90 && st.topPct > 90; }));
  t.eq('2 three junk spreads make no squad', ctx.pvpTeamFor('great'), null);
  const mid = ['Mimikyu', 'Cramorant', 'Corviknight'].map(n => withRanks(n, bestIvs(n, 'great'), { cp: 1490 }));
  t.ok('2 control: the best spreads of the same three do make a squad', !!makeCtx(mid).pvpTeamFor('great'));
  const mixed = makeCtx([junk[0], mid[1], mid[2], withRanks('Azumarill', [15, 15, 15], { cp: 1490 })]);
  const team = mixed.pvpTeamFor('great');
  t.ok('2 a junk copy is left out when the others fill the squad', !!team && !team.members.some(c => c.p === junk[0]), team && team.members.map(c => c.p.name));
  const ctxW = makeCtx(junk, { squadWhy: method('squadWhy') && method('squadWhy').bind(ctx), leagueBand: () => ({ floor: 0 }) });
  const w = ctxW.squadWhy ? ctxW.squadWhy('great', null, null, 'Mimikyu', null) : '';
  t.ok('2 squadWhy names the junk spread', /worst 10%/.test(w), w);
}

// ---- 4: Master rows ------------------------------------------------------------------------------------------------------------------------
{
  const dead = { rankPct: 0 };
  const mk = (name, ivs, o) => mon(name, ivs, { cp: 4000, great: dead, ultra: dead, little: dead, master: { rankPct: m.rankPctForLeague(m.BASE_STATS[dexOf(name)], ivs, 'master', false), evolvesTo: name }, ...o });
  const chains = { Beldum: ['Beldum', 'Metagross'], Metagross: ['Metagross'] };
  const metaBase = m.BASE_STATS[dexOf('Metagross')];
  t.ok('4 fixture: Metagross 11/11/11 is 90%+ but fails the Master spread gate; 15/15/15 passes', m.rankPctForLeague(metaBase, [11, 11, 11], 'master', false) >= 90 && !m.masterSpreadOk(metaBase, [11, 11, 11], false) && m.masterSpreadOk(metaBase, [15, 15, 15], false));
  const run = roster => makeCtx(roster, { chains }).cupBuildRows('master', null, 'master', m.leagueOf('master').gmCp, false);
  const bad = rowOf(run([mk('Metagross', [11, 11, 11])]), 'Metagross');
  t.ok('4 a Metagross 11/11/11 is WEAK, not READY', !!bad && bad.status === 'WEAK' && /not a top spread/.test(bad.detail), bad && [bad.status, bad.detail]);
  const hundo = rowOf(run([mk('Metagross', [15, 15, 15])]), 'Metagross');
  t.ok('4 a Metagross 15/15/15 is READY', !!hundo && hundo.status === 'READY', hundo && hundo.status);
  const beldum = rowOf(run([mk('Beldum', [15, 15, 15], { cp: 300 })]), 'Metagross');
  t.ok('4 a Beldum 15/15/15 is an EVOLVE row for Metagross, not GET', !!beldum && beldum.status === 'EVOLVE' && /Evolve your Beldum/.test(beldum.detail), beldum && [beldum.status, beldum.detail]);
  const beldumBad = rowOf(run([mk('Beldum', [11, 11, 11], { cp: 300 })]), 'Metagross');
  t.ok('4 a Beldum 11/11/11 is WEAK (its Metagross would fail the gate)', !!beldumBad && beldumBad.status === 'WEAK', beldumBad && beldumBad.status);
  const both = rowOf(run([mk('Metagross', [11, 11, 11]), mk('Beldum', [15, 15, 15], { cp: 300 })]), 'Metagross');
  t.ok('4 with both, the copy that passes the gate is the one shown', !!both && both.status === 'EVOLVE', both && both.status);
}

// ---- 3: the squad looks an Alolan copy up as the Alolan form -------------------------------------------------------------------------------
{
  const ninA = m.pvpMatchupsFor('Ninetales', false, 'great', 'Alolan'), ninK = m.pvpMatchupsFor('Ninetales', false, 'great', '');
  t.ok('3 fixture: Alolan and Kanto Ninetales have different matchup rows', !!ninA && !!ninK && JSON.stringify(ninA) !== JSON.stringify(ninK));
  const ivs = bestIvs('Ninetales', 'great', 'Alolan');
  const vul = withRanks('Vulpix', bestIvs('Ninetales', 'great', 'Alolan'), { form: 'Alolan', cp: 1450, great: { rankPct: rankOf('Ninetales', ivs, 'great', 'Alolan'), evolvesTo: 'Ninetales' } });
  const goods = ['Registeel', 'Azumarill', 'Stunfisk', 'Medicham'].map(n => withRanks(n, bestIvs(n, 'great'))).filter(p => makeCtx([]).pvpAssess(p, 'great') && m.pvpMatchupsFor(p.name, false, 'great', ''));
  const ctx = makeCtx([vul, goods[0], goods[1]]);
  const a = ctx.pvpAssess(vul, 'great');
  t.ok('3 fixture: the Alolan Vulpix is a squad candidate (S/A/B, 90%+)', !!a && a.tierRank <= 2 && a.rank >= 90 && goods.length >= 2, a && [a.tier, a.rank]);
  const team = ctx.pvpTeamFor('great');
  const mem = team && team.members.find(c => c.p === vul);
  t.ok('3 the Alolan Vulpix is in the squad', !!mem);
  t.ok('3 and carries the Alolan Ninetales matchups, not the Kanto row', !!mem && JSON.stringify(mem.mu) === JSON.stringify(ninA), mem && mem.mu && mem.mu.counters.length);
  // a plain copy still gets the form-less row
  const plain = withRanks('Ninetales', bestIvs('Ninetales', 'great'), { cp: 1450 });
  const team2 = makeCtx([plain, goods[0], goods[1]]).pvpTeamFor('great');
  const mem2 = team2 && team2.members.find(c => c.p === plain);
  t.ok('3 a Kanto Ninetales still gets the Kanto row', !!mem2 && JSON.stringify(mem2.mu) === JSON.stringify(ninK));
}

// ---- 5: form-string aliasing ---------------------------------------------------------------------------------------------------------------
{
  // An Alolan Vulpix is graded as the Ninetales it becomes (Alolan Ninetales 170/207/177, Kanto 169/190/177).
  const vA = m.BASE_STATS_BY_FORM[dexOf('Ninetales') + '_alola'], vK = m.BASE_STATS[dexOf('Ninetales')];
  t.ok('5 fixture: Alolan and Kanto Ninetales have different base stats', !!vA && !!vK && vA.join() !== vK.join());
  t.eq('5 formBaseKey maps the spellings', ['Alolan', 'alola', 'Alola', 'Paldean', 'Galar', 'Hisui', 'Galarian'].map(m.formBaseKey), ['alola', 'alola', 'alola', 'paldea', 'galarian', 'hisuian', 'galarian']);
  const ctx = makeCtx([]);
  t.ok('5 gradeBaseFor: Alolan, alola and Alola all give the Alolan base', ['Alolan', 'alola', 'Alola'].every(f => ctx.gradeBaseFor(mon('Vulpix', [0, 15, 15], { form: f, great: { evolvesTo: 'Ninetales' } }), 'great') === vA),
    ['Alolan', 'alola', 'Alola'].map(f => String(ctx.gradeBaseFor(mon('Vulpix', [0, 15, 15], { form: f, great: { evolvesTo: 'Ninetales' } }), 'great'))));
  // masterBestFor / masterFormFor: a pretend Master tier for Ninetales so the base matters. Find IVs that pass on the Alolan base only.
  const nA = m.BASE_STATS_BY_FORM[dexOf('Ninetales') + '_alola'], nK = m.BASE_STATS[dexOf('Ninetales')];
  let pick = null;
  const okOn = (b, v) => m.rankPctForLeague(b, v, 'master', false) >= 90 && m.masterSpreadOk(b, v, false);
  for (let a = 0; a < 16 && !pick; a++) for (let d = 0; d < 16 && !pick; d++) for (let s = 0; s < 16 && !pick; s++) if (okOn(nA, [a, d, s]) !== okOn(nK, [a, d, s])) pick = [a, d, s];
  t.ok('5 fixture: a spread that passes the Master gate on one Ninetales base and not the other', !!pick);
  const alolaOk = !!pick && okOn(nA, pick);
  const fake = { ...m, pvpTierFor: (n, sh, tk, f) => (tk === 'master' && n === 'Ninetales') ? { tier: 'S', score: 90 } : m.pvpTierFor(n, sh, tk, f) };
  ['Alolan', 'alola'].forEach(f => {
    const p = mon('Ninetales', pick || [15, 15, 15], { form: f });
    const c = makeCtx([p], null, fake);
    const mf = c.masterFormFor(p), mb = c.masterBestFor(p);
    t.ok('5 masterFormFor reads the Alolan base for form ' + f, !!mf && Math.abs(mf.rank - m.rankPctForLeague(nA, pick, 'master', false)) < 1e-9 && mf.spreadOk === alolaOk, mf);
    t.ok('5 masterBestFor reads the Alolan base for form ' + f, alolaOk ? !!mb && mb.name === 'Ninetales' : mb === null, mb);
  });
}

// ---- 6: a regional copy is not offered a Mega -----------------------------------------------------------------------------------------------
{
  const mega = roster => makeCtx(roster).megaReadyData(10, 10000);
  const plain = mon('Slowbro', [15, 15, 15], { cp: 2000 });
  t.ok('6 fixture: a Kanto Slowbro is offered Slowbro', mega([plain]).some(x => /^Slowbro/.test(x.name)), mega([plain]).map(x => x.name));
  t.eq('6 a Galarian Slowbro is not', mega([mon('Slowbro', [15, 15, 15], { cp: 2000, form: 'Galarian' })]).filter(x => /^Slowbro/.test(x.name)), []);
  t.ok('6 with both, the Kanto copy is the one offered', mega([mon('Slowbro', [15, 15, 15], { cp: 2000, form: 'Galar' }), mon('Slowbro', [15, 14, 14], { cp: 2000 })]).some(x => /^Slowbro/.test(x.name)));
}

// ---- 7: Little 'PvP ready' uses the tags' bar; 'needs a move' -----------------------------------------------------------------------------------
{
  const dead = { rankPct: 0 };
  // Hoothoot 3/12/12: 96.7% in Little and in the best 5.005% of spreads: 'good' (top 10%) passes, 'excellent' (top 5%) does not.
  const hoot = withRanks('Hoothoot', [3, 12, 12], { cp: 450, great: dead, ultra: dead });
  const ctx = makeCtx([hoot]);
  t.ok('7 fixture: Hoothoot 3/12/12 meets Good but not Excellent (the tags use Excellent)', ctx.gradeMeets(hoot, 'little', null, 'good', true) === true && ctx.gradeMeets(hoot, 'little', null, 'excellent', true) === false);
  t.eq('7 so it is not "PvP ready"', ctx.isPvpWorthy(hoot), false);
  const good = withRanks('Hoothoot', bestIvs('Hoothoot', 'little'), { cp: 450, great: dead, ultra: dead });
  t.eq('7 control: a best-spread Hoothoot still is', ctx.isPvpWorthy(good), true);
  // moves
  const ctx2 = makeCtx([]);
  t.eq('7 moveNotLearnable: a move no pool lists', (ctx2.moveNotLearnable || (() => undefined))('Altaria', '', 'Hurricane'), true);
  t.eq('7 moveNotLearnable: a TM move is learnable', (ctx2.moveNotLearnable || (() => undefined))('Altaria', '', 'dragon pulse'), false);
  t.eq('7 moveNotLearnable: an Elite TM move is learnable', (ctx2.moveNotLearnable || (() => undefined))('Altaria', '', 'moonblast'), false);
  const note = a => ctx2.tmNeedNote(a);
  t.eq('7 tmNeedNote: every missing move is not TM-learnable -> needs a move', note({ movesOk: false, missing: ['a'], missingNoTm: ['a'] }), ' · needs a move');
  t.eq('7 tmNeedNote: a mix keeps the TM wording', note({ movesOk: false, missing: ['a', 'b'], missingNoTm: ['a'] }), ' · needs a TM');
  t.eq('7 tmNeedNote: Elite TM unchanged', note({ movesOk: false, missing: ['a'], missingNoTm: [], missingElite: ['a'] }), ' · needs an Elite TM');
  t.eq('7 tmNeedNote: no data keeps the TM wording', note({ movesOk: false, missing: ['a'] }), ' · needs a TM');
  // end to end: a copy missing a move the pool never lists
  const alt = withRanks('Altaria', bestIvs('Altaria', 'great'), { cp: 1490, quickMove: 'Nothing', chargeMove: 'Nothing', chargeMove2: 'Nothing' });
  const a = makeCtx([alt]).pvpAssess(alt, 'great');
  t.ok('7 pvpAssess carries missingNoTm (a subset of missing)', !!a && Array.isArray(a.missingNoTm) && a.missingNoTm.every(x => a.missing.includes(x)), a && a.missingNoTm);
}

t.exit();
