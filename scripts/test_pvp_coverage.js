#!/usr/bin/env node
/**
 * test_pvp_coverage.js - the squad builder checks what its MOVES hit, not only what hits its members.
 *   1. pokemon-mechanics.js: pvpMoveTypeFor names the type of a PvPoke fast or charged move.
 *   2. teamQualityRules carries the coverage constants; metaPicksFor lists a cup's top tier S rows (best score first, weighted by rank) with their typing.
 *   3. squadMoveCoverage: a type that two or more members have as a charged move is "shared"; a top pick that resists it, and that no charged move of the squad hits
 *      super effectively, is hit poorly. The line names the types and the picks; none flagged says "Move types cover the meta."; the penalty is capped.
 *   4. pvpTeamFor: three Fairy movers lose to a close squad with spread move types, not to a clearly worse one; a squad with no shared move type is scored exactly as before
 *      (average less the grade and defensive type penalties); the line is on the squad; every league and cup table has picks.
 * Methods are extracted from Scout Dashboard.dc.html and run on synthetic rosters against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_coverage.js     (COVER_SRC / COVER_MECH run it against another copy of the page / mechanics source)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.COVER_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(process.env.COVER_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
  return vctx.window.PokemonMechanics;
})();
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
  'pvpAssess', '_pvpAssessRaw', 'moveKey', 'gradeMeets', 'pvpTeamFor', 'tmNeedNote', 'typeOf', 'typesOf', 'moveNotLearnable', 'needsEliteTM', '_needsEliteTMRaw',
  'copyGradeFor', 'copyGradeMeets', 'copyGradeText', 'teamQualityRules', 'squadTypeShare', 'metaPicksFor', 'squadMoveCoverage'];
function makeCtx(roster, extra) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, roster, typeTable: {} }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true,
    inBand: () => true, pvpSimMu: () => null, evoInfoFor: () => null, evalLevelOf: () => ({ level: null }), memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, evoChainNames: p => [p.name], megaEvolveInfoFor: () => null,
  }, extra || {});
  return ctx;
}
const dexOf = n => m.resolveDexByName(n);
const mon = (name, ivs, o) => ({ idx: name + (o && o.form || '') + ivs.join('/') + (o && o.shadow ? 's' : ''), name, dex: dexOf(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, ...o });
const baseOf = (name, form) => (form && m.BASE_STATS_BY_FORM[dexOf(name) + '_' + m.formBaseKey(form)]) || m.BASE_STATS[dexOf(name)];
const rankOf = (name, ivs, lk, form, sh) => m.rankPctForLeague(baseOf(name, form), ivs, lk, !!sh);
const withRanks = (name, ivs, o) => { const f = o && o.form, s = o && o.shadow; return mon(name, ivs, { great: { rankPct: rankOf(name, ivs, 'great', f, s), evolvesTo: name }, ultra: { rankPct: rankOf(name, ivs, 'ultra', f, s), evolvesTo: name },
  little: { rankPct: rankOf(name, ivs, 'little', f, s), evolvesTo: name }, ...o }); };
const bestIvs = (name, lk, form, sh) => { let b = null; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = rankOf(name, [a, d, s], lk, form, sh); if (!b || r > b.r) b = { ivs: [a, d, s], r }; } return b.ivs; };
const mk = (n, o) => withRanks(n, bestIvs(n, 'great', o && o.form, o && o.shadow), { cp: 1495, quickMove: 'x', ...o });

// Against a page without the new methods (origin/main) the checks must fail on behaviour, not crash.
const probe = makeCtx([]);
const has = n => typeof probe[n] === 'function';
const cover = (es, key) => has('squadMoveCoverage') ? probe.squadMoveCoverage(es, key || 'cup:mega@1500') : { groups: [], penalty: 0, line: '(missing)' };
const mt = n => typeof m.pvpMoveTypeFor === 'function' ? m.pvpMoveTypeFor(n) : '(missing)';

// ---- 1: move types ------------------------------------------------------------------------------------------------------------------------------
{
  t.ok('1 pvpMoveTypeFor is exported', typeof m.pvpMoveTypeFor === 'function');
  t.eq('1 a charged move: play rough is Fairy', mt('play rough'), 'Fairy');
  t.eq('1 a charged move: moonblast is Fairy', mt('moonblast'), 'Fairy');
  t.eq('1 a fast move: shadow claw is Ghost', mt('shadow claw'), 'Ghost');
  t.eq('1 a plus move ("night shade plus") is typed', mt('night shade plus'), 'Ghost');
  t.eq('1 flamethrower is Fire', mt('flamethrower'), 'Fire');
  t.eq('1 an unknown move is null', mt('not a move'), null);
  t.eq('1 an empty name is null', mt(''), null);
}

// ---- 2: constants and the cup's top picks -------------------------------------------------------------------------------------------------------
{
  const Q = has('teamQualityRules') ? probe.teamQualityRules() : {};
  t.ok('2 teamQualityRules carries the coverage constants', Q.coverTopN > 0 && Q.coverStep > 0 && Q.coverCap > 0, Q);
  t.ok('2 the step is small: a shared type costs less than the defensive shared-type penalty', Q.coverStep < Q.sharedTypeTwo / 2 && Q.coverCap < Q.sharedTypeTwo, Q);
  const picks = has('metaPicksFor') ? probe.metaPicksFor('cup:mega@1500') : [];
  t.ok('2 the Mega cup lists at most coverTopN picks', picks.length > 0 && picks.length <= Q.coverTopN, picks.length);
  t.eq('2 best score first: Sableye (Mega)', picks[0] && picks[0].id, 'sableye_mega');
  t.ok('2 every pick is tier S in the cup table', picks.every(k => (m.pvpTableFor('cup:mega@1500')[k.id] || {}).tier === 'S'));
  t.ok('2 weights go from 1 down, never up', picks.length > 1 && picks[0].w === 1 && picks.every((k, i) => i === 0 || k.w <= picks[i - 1].w) && picks[picks.length - 1].w >= 0.5);
  const mel = picks.find(k => k.id === 'melmetal');
  t.eq('2 Melmetal is a pick and is Steel', mel && mel.types, ['Steel']);
  t.eq('2 pretty names', mel && mel.name, 'Melmetal');
  t.eq('2 an unknown table has no picks', has('metaPicksFor') ? probe.metaPicksFor('cup:nope@1') : [], []);
  const great = has('metaPicksFor') ? probe.metaPicksFor('great') : [];
  t.ok('2 an open league has picks from its own table', great.length > 0 && great.every(k => (m.pvpTableFor('great')[k.id] || {}).tier === 'S'), great.length);
  // every league and every cup table (all cups, not only Mega)
  const keys = ['great', 'ultra', 'little', 'master', ...Object.keys(m.PVP_CUP_TABLES).map(k => 'cup:' + k)];
  const empty = keys.filter(k => !(has('metaPicksFor') && probe.metaPicksFor(k).length));
  t.eq('2 every league and cup table has top picks', empty, []);
}

// ---- 3: squadMoveCoverage ------------------------------------------------------------------------------------------------------------------------
{
  const fairy3 = [{ name: 'A', fast: 'Dragon', charged: ['Fairy'] }, { name: 'B', fast: 'Ghost', charged: ['Fairy'] }, { name: 'C', fast: 'Water', charged: ['Fairy'] }];
  const c = cover(fairy3);
  t.ok('3 three Fairy chargers: Fairy is flagged', c.groups.length === 1 && c.groups[0].type === 'Fairy', c.line);
  const ids = c.groups[0] ? c.groups[0].picks.map(k => k.id) : [];
  t.ok('3 Melmetal (Steel) and Clodsire (Poison) resist it and nothing answers them', ids.includes('melmetal') && ids.includes('clodsire'), ids);
  t.ok('3 the line names the resisting types and the picks', /^Fairy moves hit poorly into .*Steel.*\(.*Melmetal.*\)$/.test(c.line) && /Poison/.test(c.line), c.line);
  t.ok('3 the penalty is positive and capped', c.penalty > 0 && c.penalty <= probe.teamQualityRules().coverCap + 1e-9, c.penalty);
  // Two members are enough; one is not.
  t.ok('3 two members sharing Fairy is flagged', cover([{ name: 'A', charged: ['Fairy'] }, { name: 'B', charged: ['Fairy', 'Fire'] }, { name: 'C', charged: ['Ghost'] }]).groups.some(g => g.type === 'Fairy'));
  const one = cover([{ name: 'A', charged: ['Fairy'] }, { name: 'B', charged: ['Ghost'] }, { name: 'C', charged: ['Water'] }]);
  t.eq('3 one Fairy member is not a shared type', one.groups, []);
  t.eq('3 nothing flagged says the moves cover the meta', one.line, 'Move types cover the meta.');
  t.eq('3 nothing flagged costs nothing', one.penalty, 0);
  // A charged move of another type that hits the resister super effectively answers it: Fighting hits Melmetal / Tinkaton / Corviknight (Steel), so Steel drops out.
  const withFight = cover([{ name: 'A', charged: ['Fairy', 'Fighting'] }, { name: 'B', charged: ['Fairy'] }, { name: 'C', charged: ['Fairy'] }]);
  const wIds = withFight.groups[0] ? withFight.groups[0].picks.map(k => k.id) : [];
  t.ok('3 a Fighting charged move answers the Steel picks', !wIds.includes('melmetal') && ids.includes('melmetal') && wIds.includes('clodsire'), wIds);
  // A fast move only chips: Water fast (Bubble) hits Clodsire (Poison/Ground) super effectively but does not answer it.
  t.ok('3 a fast move does not answer a resist', ids.includes('clodsire'), ids);
  // A resisted type nobody shares is not flagged however many picks resist it.
  t.eq('3 a type only one member relies on is never flagged', cover([{ name: 'A', charged: ['Fairy'] }, { name: 'B', charged: ['Steel'] }, { name: 'C', charged: ['Poison'] }]).groups, []);
  // Scale: more weighted resisters cost more.
  const few = cover([{ name: 'A', charged: ['Ghost'] }, { name: 'B', charged: ['Ghost'] }, { name: 'C', charged: ['Ghost'] }]);
  t.ok('3 a type fewer picks resist costs no more than one many picks resist', few.penalty <= c.penalty + 1e-9 && (c.penalty > few.penalty || c.penalty === probe.teamQualityRules().coverCap), [few.penalty, c.penalty]);
  t.eq('3 no entries: nothing', cover([]).line, '');
  t.eq('3 a cup with no ranking: nothing', cover(fairy3, 'cup:nope@1').line, '');
}

// ---- 4: pvpTeamFor -------------------------------------------------------------------------------------------------------------------------------
{
  const SCORES = {}, MOVES = {};
  const mech = Object.create(m);
  mech.pvpTierFor = name => SCORES[name] != null ? { score: SCORES[name], tier: 'S' } : null;
  mech.pvpMatchupsFor = () => ({ counters: [], matchups: [] });
  mech.pvpMovesetFor = name => MOVES[name] ? { fast: MOVES[name][0], charged: MOVES[name].slice(1) } : null;
  const noShare = { squadTypeShare: () => ({ groups: [], penalty: 0, line: '' }) };
  const run = (roster, extra) => makeCtx(roster, { mechanics: mech, ...(extra || {}) }).pvpTeamFor('great');
  const names = tm => tm ? tm.members.map(c => c.p.name).sort().join(' + ') : null;
  const A = mk('Mimikyu'), B = mk('Azumarill'), C = mk('Altaria'), D = mk('Clodsire'), E = mk('Skarmory');
  // Fairy x3 against a non-Fairy fourth that is a hair weaker. Skarmory is the odd one out: Rock Slide / Fighting-free, so it shares nothing.
  Object.assign(MOVES, { Mimikyu: ['shadow claw', 'shadow sneak', 'play rough'], Azumarill: ['bubble', 'ice beam', 'play rough'], Altaria: ['dragon breath', 'moonblast', 'sky attack'], Clodsire: ['poison sting', 'earthquake', 'stone edge'], Skarmory: ['air slash', 'sky attack', 'brave bird'] });
  Object.assign(SCORES, { Mimikyu: 92, Azumarill: 92, Altaria: 92, Clodsire: 91.9, Skarmory: 91.9 });
  const noCover = { ...noShare, squadMoveCoverage: undefined };
  t.eq('4 control: with move coverage off the Fairy trio is picked on the average', names(run([A, B, C, D], noCover)), 'Altaria + Azumarill + Mimikyu');
  const fairy = run([A, B, C], noShare);
  t.eq('4 the Fairy trio is the squad when it is all there is', names(fairy), 'Altaria + Azumarill + Mimikyu');
  t.ok('4 pvpTeamFor carries the move coverage and its line', !!fairy && !!fairy.moveCover && typeof fairy.moveLine === 'string' && /^Fairy moves hit poorly into /.test(fairy.moveLine), fairy && fairy.moveLine);
  t.ok('4 and the penalty is in the score', !!fairy && !!fairy.moveCover && fairy.moveCover.penalty > 0 && Math.abs(fairy.score - (fairy.avg - fairy.moveCover.penalty)) < 0.011, fairy && [fairy.score, fairy.avg]);
  Object.assign(SCORES, { Mimikyu: 92, Azumarill: 92, Altaria: 92, Clodsire: 91.7 });
  // The four are the whole pool: Clodsire replaces one Fairy mover. A close species wins over a third Fairy mover.
  const flip = run([A, B, C, D], noShare);
  t.ok('4 a close non-Fairy species replaces one of three Fairy movers', !!flip && flip.members.some(c => c.p.name === 'Clodsire') && names(flip) !== 'Altaria + Azumarill + Mimikyu', names(flip));
  SCORES.Clodsire = 60;
  t.ok('4 a clearly weaker species does not', names(run([A, B, C, D], noShare)) === 'Altaria + Azumarill + Mimikyu', names(run([A, B, C, D], noShare)));
  // A squad with no shared move type is scored exactly as before: the average (every spread here is Excellent or better, defensive share is off).
  Object.assign(SCORES, { Mimikyu: 92, Clodsire: 91, Skarmory: 90 });
  const spread = run([A, D, E], noShare);
  t.ok('4 no shared charged type: no penalty, score is the average', !!spread && !!spread.moveCover && spread.moveCover.penalty === 0 && Math.abs(spread.score - Math.round(spread.avg * 100) / 100) < 0.011 && spread.moveLine === 'Move types cover the meta.', spread && [spread.score, spread.avg, spread.moveLine]);
  // The Mega cup's table is read for a cup squad (all cups, not only Mega): the same roster on a cup key finds that table's picks.
  const cupTeam = makeCtx([A, B, C], { mechanics: mech, ...noShare }).pvpTeamFor('great', null, 'cup:mega@1500');
  t.ok('4 a cup squad is judged against that cup\'s picks', !!cupTeam && cupTeam.moveCover && cupTeam.moveCover.groups.length > 0 && cupTeam.moveCover.groups[0].picks.some(k => k.id === 'melmetal'), cupTeam && cupTeam.moveLine);
  // A page without the new method (older stubs) keeps the plain score.
  const stub = makeCtx([A, B, C, D], { mechanics: mech, squadMoveCoverage: undefined, ...noShare }).pvpTeamFor('great');
  t.ok('4 without squadMoveCoverage the squad is built as before', !!stub && stub.moveCover && stub.moveCover.penalty === 0);
}

t.exit();
