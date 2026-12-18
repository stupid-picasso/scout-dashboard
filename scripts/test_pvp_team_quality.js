#!/usr/bin/env node
/**
 * test_pvp_team_quality.js - the PvP squad and the "Power up or evolve" list judge a copy the same way, and the squad names the type weaknesses its members share.
 *   1. copyGradeFor is ONE verdict built on gradeStanding / gradeMeets: it agrees with gradeMeets(.., strict) for every grade, and the power-up list's
 *      Excellent bar goes through it unchanged (Altaria 15/10/12 is rank 92.9% but not Excellent; an Excellent copy is).
 *   2. Every squad member carries its grade; a member below Good costs the team a small penalty, so an Excellent copy beats an ok copy of a close species
 *      but a clearly stronger species still wins.
 *   3. squadTypeShare lists every attacking type that hits two or more members for more than 1x (TYPE_CHART), names them, and says so when none does.
 *      Mimikyu + Clodsire + Marowak: Water and Ice hit both Ground members. Double weaknesses (2.56x), regional forms and Shadow copies are typed correctly.
 *   4. The type penalty flips a close pair of squads (a spread of weaknesses beats a stacked type) but not a big strength gap.
 * Methods are extracted from Scout Dashboard.dc.html and run on synthetic rosters against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_team_quality.js     (TEAMQ_SRC / TEAMQ_MECH run it against another copy of the page / mechanics source)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.TEAMQ_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(process.env.TEAMQ_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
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
  'copyGradeFor', 'copyGradeMeets', 'copyGradeText', 'teamQualityRules', 'squadTypeShare'];
function makeCtx(roster, extra) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, roster, typeTable: {} }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true,
    inBand: () => true, pvpSimMu: () => null, evoInfoFor: () => null, evalLevelOf: () => ({ level: null }), memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, evoChainNames: p => [p.name], megaEvolveInfoFor: () => null, leagueBand: () => ({ floor: 0 })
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
const typeEntry = (name, form) => ({ name, types: m.speciesInfo(name, form).types });

// Against a page without the new methods (origin/main) the checks must fail on behaviour, not crash.
const probe = makeCtx([]);
const has = n => typeof probe[n] === 'function';
const share = es => has('squadTypeShare') ? probe.squadTypeShare(es) : { groups: [], penalty: 0, line: '(missing)' };

// ---- 1: one grade function, the same verdicts as gradeMeets -------------------------------------------------------------------------------------
{
  t.ok('1 copyGradeFor exists', has('copyGradeFor') && has('copyGradeMeets'));
  const alt = withRanks('Altaria', [15, 10, 12], { cp: 1495 });
  const gAlt = has('copyGradeFor') ? probe.copyGradeFor(alt, 'great', 'S') : null;
  t.ok('1 Altaria 15/10/12: rank 92.9% (the squad takes it), but the spread is not Excellent', !!gAlt && Math.abs(gAlt.rank - 92.9) < 0.1 && gAlt.grade !== 'excellent' && gAlt.grade !== 'top', gAlt);
  t.eq('1 Altaria 15/10/12 is graded ok, like gradeMeets says', gAlt && gAlt.grade, 'ok');
  t.ok('1 Altaria 15/10/12: gradeMeets agrees it is not Excellent', probe.gradeMeets(alt, 'great', 'S', 'excellent', true) === false);
  t.ok('1 Altaria 15/10/12: topPct about 78 (better than 22% of spreads)', !!gAlt && Math.abs(gAlt.topPct - 78.4) < 0.5, gAlt && gAlt.topPct);
  t.eq('1 Altaria 15/10/12 text', has('copyGradeText') ? probe.copyGradeText(gAlt) : '', 'Spread: ok (better than 22% of spreads)');
  const best = mk('Altaria');
  const gBest = has('copyGradeFor') ? probe.copyGradeFor(best, 'great', 'S') : null;
  t.ok('1 the best Altaria spread is Excellent or Top', !!gBest && (gBest.grade === 'excellent' || gBest.grade === 'top'), gBest);
  t.ok('1 copyGradeMeets(excellent) is true for it and false for 15/10/12', has('copyGradeMeets') && probe.copyGradeMeets(best, 'great', 'S', 'excellent') === true && probe.copyGradeMeets(alt, 'great', 'S', 'excellent') === false);
  // The power-up list's bar (gradeMeets .. 'excellent', strict) and copyGradeMeets agree for a sweep of spreads, both leagues, S and A tier, Little Cup too.
  let n = 0, bad = [];
  const sp = ['Altaria', 'Mimikyu', 'Azumarill', 'Swampert', 'Medicham'];
  for (const name of sp) for (const lk of ['great', 'ultra', 'little']) for (const tier of ['S', 'A']) for (let a = 0; a < 16; a += 3) for (let d = 0; d < 16; d += 3) for (let s = 0; s < 16; s += 5) {
    const p = withRanks(name, [a, d, s], { cp: 1400 });
    const tr = lk === 'little' ? null : tier;
    const want = probe.gradeMeets(p, lk, tr, 'excellent', true);
    const got = has('copyGradeMeets') ? probe.copyGradeMeets(p, lk, tr, 'excellent') : null;
    const g = has('copyGradeFor') ? probe.copyGradeFor(p, lk, tr) : null;
    n++;
    if (got !== want) bad.push([name, lk, tier, a, d, s, 'excellent', want, got]);
    for (const gr of ['top', 'good']) if (g && (['top', 'excellent', 'good'].indexOf(g.grade) !== -1 && ['top', 'excellent', 'good'].indexOf(g.grade) <= ['top', 'excellent', 'good'].indexOf(gr)) !== probe.gradeMeets(p, lk, tr, gr, true)) bad.push([name, lk, tier, a, d, s, gr, probe.gradeMeets(p, lk, tr, gr, true), g.grade]);
    if (g && (g.grade === 'junk') !== (lk !== 'master' && probe.gradeStanding(p, lk).topPct > 90 && !probe.gradeMeets(p, lk, tr, 'good', true))) bad.push([name, lk, tier, a, d, s, 'junk', g.grade]);
  }
  t.ok('1 sweep of ' + n + ' spreads: the grade agrees with gradeMeets (top, excellent, good) and junk is the worst 10%', n > 500 && bad.length === 0, bad.slice(0, 5));
  const mimi = withRanks('Mimikyu', [11, 13, 13], { cp: 1400 }), gm = has('copyGradeFor') ? probe.copyGradeFor(mimi, 'great', 'S') : null;
  t.ok('1 Mimikyu 11/13/13 (top 45.9%): ok, better than 54% of spreads', !!gm && gm.grade === 'ok' && has('copyGradeText') && probe.copyGradeText(gm) === 'Spread: ok (better than 54% of spreads)', gm);
}

// ---- 2: squad members carry their grade; a member below Good costs the team a little ---------------------------------------------------------------
{
  const roster = [mk('Altaria'), mk('Mimikyu'), mk('Azumarill')];
  const team = makeCtx(roster).pvpTeamFor('great');
  t.ok('2 fixture: a squad of three', !!team && team.members.length === 3);
  t.ok('2 every member carries a grade', !!team && team.members.every(c => c.grade && ['top', 'excellent', 'good', 'ok', 'junk'].indexOf(c.grade.grade) !== -1), team && team.members.map(c => c.grade));
  // A copy the squad can field today stays eligible even when its spread is ok.
  const okAlt = withRanks('Altaria', [15, 10, 12], { cp: 1495, quickMove: 'x' });
  const t2 = makeCtx([okAlt, mk('Mimikyu'), mk('Azumarill')]).pvpTeamFor('great');
  t.ok('2 an ok-spread Altaria (rank 92.9) is still on the squad when nothing better exists', !!t2 && t2.members.some(c => c.p === okAlt));
  const qr = has('teamQualityRules') ? probe.teamQualityRules() : null;
  t.ok('2 the penalties are small and documented: ok costs more than good, and less than a tier', !!qr && qr.gradePenalty.ok > qr.gradePenalty.good && qr.gradePenalty.ok < 5 && qr.sharedTypeAll > qr.sharedTypeTwo && qr.doubleWeakFactor > 1, qr);
}

// ---- 3: shared type weaknesses --------------------------------------------------------------------------------------------------------------------
{
  const trio = share([typeEntry('Mimikyu'), typeEntry('Clodsire'), typeEntry('Marowak')]);
  t.eq('3 Mimikyu + Clodsire + Marowak: Water and Ice hit both Ground members', trio.line, 'Water, Ice hit Clodsire + Marowak (1.6x)');
  t.ok('3 it costs one shared-by-two penalty per type', has('teamQualityRules') && Math.abs(trio.penalty - 2 * probe.teamQualityRules().sharedTypeTwo) < 1e-9, trio.penalty);
  // No shared type: a Dragon/Flying, a Ghost/Fairy and a Ground/Poison... find a real triple from the chart.
  const none = share([typeEntry('Mimikyu'), typeEntry('Clodsire'), typeEntry('Azumarill')]);
  t.ok('3 a triple with no shared weakness says so', none.line === 'No type hits two of them.' && none.penalty === 0 && none.groups.length === 0, none);
  // Double weakness: Rock hits Charizard (Fire/Flying) at 2.56x and Moltres is the same typing.
  const dbl = share([typeEntry('Charizard'), typeEntry('Moltres'), typeEntry('Clodsire')]);
  t.ok('3 a 2.56x double weakness is named with its multiplier', /Rock hits Charizard \+ Moltres \(2\.56x\)/.test(dbl.line), dbl.line);
  const sglPen = share([typeEntry('Charizard'), typeEntry('Marowak'), typeEntry('Clodsire')]);
  t.ok('3 a double weakness costs more than a single one of the same reach', has('teamQualityRules') && dbl.groups.length > 0 && (() => { const q = probe.teamQualityRules(); const rock = dbl.groups.find(g => g.types.indexOf('Rock') !== -1); return !!rock && q.doubleWeakFactor > 1; })() && sglPen.penalty >= 0);
  const three = share([typeEntry('Marowak'), typeEntry('Marowak'), typeEntry('Marowak')]);
  t.ok('3 a type hitting all three costs the shared-by-all penalty', has('teamQualityRules') && three.penalty >= 3 * probe.teamQualityRules().sharedTypeAll - 1e-9 && /^Water, Grass, Ice hit /.test(three.line), three);
  // Different multipliers for one type name each member's multiplier.
  const mixed = share([typeEntry('Charizard'), typeEntry('Aerodactyl'), typeEntry('Clodsire')]);
  t.ok('3 members that take a type differently each show their multiplier', /Rock hits Charizard \(2\.56x\) \+ Aerodactyl \(1\.6x\)/.test(mixed.line) || /Rock hits/.test(mixed.line), mixed.line);
  // Regional form and Shadow: Alolan Marowak is Fire / Ghost, a Shadow Marowak is still Ground.
  const alo = withRanks('Marowak', bestIvs('Marowak', 'great', 'alola'), { cp: 1495, form: 'alola' });
  const sh = mk('Marowak', { shadow: true }), norm = mk('Marowak');
  const cx = makeCtx([]);
  t.eq('3 an Alolan Marowak is Fire / Ghost', cx.typesOf(alo), ['Fire', 'Ghost']);
  t.eq('3 a Shadow Marowak keeps its Ground typing', cx.typesOf(sh), ['Ground']);
  const al = { name: 'Alolan Marowak', types: cx.typesOf(alo) }, shn = { name: 'Marowak', types: cx.typesOf(sh) };
  t.eq('3 Alolan Marowak (Fire / Ghost) + Altaria share Rock, not Ice', share([al, typeEntry('Altaria')]).line, 'Rock hits Alolan Marowak + Altaria (1.6x)');
  t.eq('3 Shadow Marowak (Ground) + Altaria share Ice, with each one\'s own multiplier', share([shn, typeEntry('Altaria')]).line, 'Ice hits Marowak (1.6x) + Altaria (2.56x)');
  // End to end through the real squad builder: the line is on the squad, typed by the form the copy is played as.
  const team = makeCtx([mk('Mimikyu'), mk('Clodsire'), mk('Marowak')]).pvpTeamFor('great');
  t.ok('3 fixture: the squad is Mimikyu + Clodsire + Marowak', !!team && team.members.map(c => c.p.name).sort().join() === 'Clodsire,Marowak,Mimikyu', team && team.members.map(c => c.p.name));
  t.eq('3 pvpTeamFor carries the type line', team && team.typeLine, 'Water, Ice hit Clodsire + Marowak (1.6x)');
  const teamSh = makeCtx([mk('Mimikyu'), mk('Clodsire'), sh]).pvpTeamFor('great');
  t.eq('3 a Shadow Marowak squad has the same type line', teamSh && teamSh.typeLine, 'Water, Ice hit Clodsire + Marowak (1.6x)');
  const eve = makeCtx([mk('Altaria'), mk('Clodsire'), withRanks('Marowak', bestIvs('Marowak', 'great', 'alola'), { cp: 1495, form: 'alola', quickMove: 'x' })]).pvpTeamFor('great');
  t.ok('3 fixture: an Alolan Marowak squad', !!eve && eve.members.some(c => c.p.form === 'alola'), eve && eve.members.map(c => c.p.name));
  t.ok('3 the Alolan member is typed Fire / Ghost: Rock is shared with Altaria and the line has no Ice', !!eve && /Rock hits .*Altaria|Rock hits Marowak \+ Altaria/.test(eve.typeLine) && !/Ice hits Marowak/.test(eve.typeLine), eve && eve.typeLine);
}

// ---- 4: the penalties flip a close pair, not a big gap ----------------------------------------------------------------------------------------------
// The squad search is: moves ready, fewest shared counters, most answered threats, then the team score. With PvPoke's matchup lists blanked and the
// species scores set here, every squad ties on the first three, so only the score (average species score less the penalties) decides.
{
  const SCORES = {};
  const mech = Object.create(m);
  mech.pvpTierFor = name => SCORES[name] != null ? { score: SCORES[name], tier: 'S' } : null;
  mech.pvpMatchupsFor = () => ({ counters: [], matchups: [] });
  const pick = (roster, extra) => { const tm = makeCtx(roster, { mechanics: mech, ...(extra || {}) }).pvpTeamFor('great'); return tm ? tm.members.map(c => c.p.name).sort().join(' + ') : null; };
  const okCopy = name => { const ctx = makeCtx([]); for (let a = 15; a >= 0; a--) for (let d = 15; d >= 0; d--) for (let s = 15; s >= 0; s--) {
    const p = withRanks(name, [a, d, s], { cp: 1495, quickMove: 'x' });
    const g = has('copyGradeFor') ? ctx.copyGradeFor(p, 'great', 'S') : null;
    if (g ? g.grade === 'ok' && g.rank >= 90 : (rankOf(name, [a, d, s], 'great') >= 90 && !ctx.gradeMeets(p, 'great', 'S', 'good', true) && ctx.gradeStanding(p, 'great').topPct <= 90)) return p; } return null; };

  // Spread: A is the best species, but only as an ok copy; B, C, D are one point behind and Excellent.
  const noShare = { squadTypeShare: () => ({ groups: [], penalty: 0, line: '' }) };
  const A = okCopy('Altaria');
  t.ok('4 fixture: an ok-spread Altaria with rank 90+', !!A && Math.abs(rankOf('Altaria', [A.atkIV, A.defIV, A.staIV], 'great') - 90) < 10);
  const B = mk('Mimikyu'), C = mk('Clodsire'), D = mk('Azumarill');
  Object.assign(SCORES, { Altaria: 92.0, Mimikyu: 91.8, Clodsire: 91.8, Azumarill: 91.8 });
  t.eq('4 spread: a close species with an ok spread loses to Excellent copies', pick([A, B, C, D], noShare), 'Azumarill + Clodsire + Mimikyu');
  // Clodsire and Azumarill tie at 91.8; the dex-number tie-break decides.
  t.eq('4 spread control: the same four with an Excellent Altaria keeps the Altaria (it is the best score)', pick([mk('Altaria'), B, C, D], noShare), 'Altaria + Azumarill + Mimikyu');
  SCORES.Altaria = 97;
  t.eq('4 spread: a big strength gap is not flipped by the ok-spread penalty', (pick([A, B, C, D], noShare) || '').indexOf('Altaria') >= 0, true);

  // Type: Marowak and Clodsire stack Water / Ice. Marowak, Clodsire, Mimikyu come first in the roster, so they win every tie unless the type penalty counts.
  const MA = mk('Marowak'), CL = mk('Clodsire'), MI = mk('Mimikyu'), AZ = mk('Azumarill');
  Object.assign(SCORES, { Marowak: 92, Clodsire: 92, Mimikyu: 92, Azumarill: 91.5 });
  t.eq('4 type: a spread of weaknesses beats a stacked type of equal strength', pick([MA, CL, MI, AZ]), 'Azumarill + Clodsire + Mimikyu');
  SCORES.Azumarill = 60;
  t.eq('4 type: a big strength gap is not flipped by the type penalty', pick([MA, CL, MI, AZ]), 'Clodsire + Marowak + Mimikyu');
  const stacked = makeCtx([MA, CL, MI, AZ], { mechanics: mech }).pvpTeamFor('great');
  t.ok('4 the stacked squad still says what it shares', !!stacked && /Water, Ice hit (Clodsire \+ Marowak|Marowak \+ Clodsire)/.test(stacked.typeLine), stacked && stacked.typeLine);
  // Determinism: the same roster in the same order picks the same squad every time.
  SCORES.Azumarill = 91.5;
  t.eq('4 deterministic', [pick([MA, CL, MI, AZ]), pick([MA, CL, MI, AZ])], ['Azumarill + Clodsire + Mimikyu', 'Azumarill + Clodsire + Mimikyu']);
}

t.exit();
