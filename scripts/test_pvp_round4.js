#!/usr/bin/env node
/**
 * test_pvp_round4.js — the fourth PvP audit fixes: the squad keeps a Stunfisk and a Galarian Stunfisk apart, "What to build" matches owned copies by PvPoke
 * id (Galarian Corsola, Ho-Oh), the cup top list ranks by the better of the normal and Shadow score and drops tier-less rows, Little tier B is not
 * "PvP ready", Master counts toward "PvP ready", Primal Kyogre / Groudon are suggested as Mega-ready picks, and a squad / tag member missing its
 * recommended moves says it needs a TM (without changing the squad order).
 * Methods are extracted from Scout Dashboard.dc.html and run against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_round4.js            (PVP_ROUND4_SRC=<file> runs it against another copy of the page source)
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(process.env.PVP_ROUND4_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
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
  'pvpAssess', '_pvpAssessRaw', 'pvpBest', 'moveKey', 'masterFormFor', 'masterBestFor', 'cupAllows', 'cupAllowsSpecies', 'isPvpWorthy', 'gradeMeets', 'goodLeagues',
  'tagDefs', 'tagGroups', 'pvpTeamFor', 'leagueTopSpecies', 'cupBuildRows', 'megaReadyData', 'squashPvpId', 'dexFromPvpokeId', 'tmNeedNote'];
function makeCtx(extra) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50 }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    needsAppraisal: () => false, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true, needsEliteTM: () => false,
    inBand: () => true, memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, evoChainNames: p => [p.name], pvpSimMu: () => null,
    typeOf: p => (m.speciesInfo(p.name, p.form) || { types: [] }).types.join(' / ')
  }, extra || {});
  return ctx;
}
const mon = (name, ivs, o) => ({ idx: name + (o && o.form || '') + ivs.join(''), name, dex: m.resolveDexByName(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, ...o });
const rankOf = (name, ivs, lk) => m.rankPctForLeague(m.BASE_STATS[m.resolveDexByName(name)], ivs, lk, false);
const withRanks = (name, ivs, o) => mon(name, ivs, { great: { rankPct: rankOf(name, ivs, 'great'), evolvesTo: name }, ultra: { rankPct: rankOf(name, ivs, 'ultra'), evolvesTo: name },
  little: { rankPct: rankOf(name, ivs, 'little'), evolvesTo: name }, ...o });
const base = name => m.BASE_STATS[m.resolveDexByName(name)];
const noMoves = o => ({ ...o, quickMove: 'Nothing', chargeMove: 'Nothing', chargeMove2: 'Nothing' });

// ---- D1: the squad keeps forms apart -------------------------------------------------------------------------------
{
  const hundo = (n, f, o) => withRanks(n, [15, 15, 15], { form: f, great: { rankPct: 100, evolvesTo: n }, ...o });
  const plain = hundo('Stunfisk', ''), galar = hundo('Stunfisk', 'Galarian'), third = hundo('Azumarill', '');
  t.ok('D1 fixture: Stunfisk S/A and Galarian Stunfisk A in Great, both with matchup data', ['', 'Galarian'].every(f => { const x = m.pvpTierFor('Stunfisk', false, 'great', f); return x && ['S', 'A'].includes(x.tier) && m.pvpMatchupsFor('Stunfisk', false, 'great', f); })
    && m.pvpTierFor('Stunfisk', false, 'great', 'Galarian').score !== m.pvpTierFor('Stunfisk', false, 'great', '').score);
  const ctx = makeCtx({ effectiveRosterForMatch: () => [plain, galar, third] });
  t.ok('D1 fixture: the three are squad candidates one by one', [plain, galar, third].every(p => { const a = ctx.pvpAssess(p, 'great'); return a && a.tierRank <= 2 && a.rank >= 90; }));
  const team = ctx.pvpTeamFor('great');
  t.ok('D1 a Stunfisk and a Galarian Stunfisk are two squad slots (three candidates make a squad)', !!team && team.members.length === 3, team && team.members.map(c => c.id));
  t.ok('D1 and both forms are in it', !!team && team.members.some(c => c.p.form === 'Galarian') && team.members.some(c => c.p.name === 'Stunfisk' && !c.p.form));
  // two copies of the same form still collapse to the better one
  const ctx2 = makeCtx({ effectiveRosterForMatch: () => [plain, hundo('Stunfisk', '', { idx: 'second', great: { rankPct: 97, evolvesTo: 'Stunfisk' } }), galar] });
  t.eq('D1 two copies of one form are still one slot (fewer than three candidates, no squad)', ctx2.pvpTeamFor('great'), null);
}

// ---- D2: "What to build" matches owned copies by PvPoke id ----------------------------------------------------------
{
  const row = (name, id, dex) => ({ name, id, dex, tier: 'S', score: 91 });
  const own = (name, form, o) => withRanks(name, [15, 15, 15], { form, great: { rankPct: 97, evolvesTo: name }, ultra: { rankPct: 97, evolvesTo: name }, ...o });
  const build = (top, roster, lk) => makeCtx({
    effectiveRosterForMatch: () => roster, leagueTopSpecies: () => top, freshRank: () => null, evoInfoFor: () => null, evalLevelOf: () => ({ level: null }),
    gradeBaseFor: () => null, cupAllows: () => true
  }).cupBuildRows(lk || 'great', null, null, 1500, false);
  const status = (top, roster, lk) => build(top, roster, lk).map(r => r.status);
  const cors = row('Corsola Galarian', 'corsola_galarian', 222);
  t.ok('D2 an owned Galarian Corsola is not "GET"', !status([cors], [own('Corsola', 'Galarian')]).includes('GET'), status([cors], [own('Corsola', 'Galarian')]));
  t.eq('D2 a plain Corsola does not satisfy the Galarian row', status([cors], [own('Corsola', '')]), ['GET']);
  t.eq('D2 no Corsola at all is GET', status([cors], []), ['GET']);
  t.ok('D2 "Galar" spelled short also matches', !status([cors], [own('Corsola', 'Galar')]).includes('GET'));
  t.ok('D2 the GET row for a regional form looks up the form\'s own stats', /Look for IVs near/.test(build([cors], [])[0].detail), build([cors], [])[0].detail);
  const stun = row('Stunfisk Galarian', 'stunfisk_galarian', 618);
  t.eq('D2 a plain Stunfisk is not a Galarian Stunfisk', status([stun], [own('Stunfisk', '')]), ['GET']);
  t.ok('D2 a Galarian Stunfisk is', !status([stun], [own('Stunfisk', 'Galarian')]).includes('GET'));
  const ho = row('Ho Oh', 'ho_oh', 250);
  t.ok('D2 an owned Ho-Oh is not "GET" (Ho Oh vs Ho-Oh)', !status([ho], [own('Ho-Oh', '', { ultra: { rankPct: 97, evolvesTo: 'Ho-Oh' } })], 'ultra').includes('GET'), status([ho], [own('Ho-Oh', '')], 'ultra'));
  const ctx = makeCtx();
  t.eq('D2 squashPvpId treats Ho-Oh, ho_oh and "Ho Oh" alike', ctx.squashPvpId ? ['Ho-Oh', 'ho_oh', 'Ho Oh'].map(ctx.squashPvpId) : null, ['hooh', 'hooh', 'hooh']);
}

// ---- D3: the top list ranks by the better form and carries Shadow rows -----------------------------------------------
{
  const ctx = makeCtx();
  const top = ctx.leagueTopSpecies(1500, 5000, null, false, 'great');
  t.ok('D3 returns rows', Array.isArray(top) && top.length > 50);
  t.ok('D3 every row has a tier and a numeric score', top.every(r => r.tier && Number.isFinite(r.score)), top.filter(r => !r.tier || !Number.isFinite(r.score)).slice(0, 3));
  t.ok('D3 sorted best first', top.every((r, i) => i === 0 || top[i - 1].score >= r.score));
  const T = m.pvpTableFor('great');
  const betterShadow = Object.keys(T).filter(k => Number.isFinite(T[k].shadowScore) && (!Number.isFinite(T[k].score) || T[k].shadowScore > T[k].score));
  t.ok('D3 fixture: some Great species are better as a Shadow', betterShadow.length >= 3, betterShadow.length);
  const nt = top.find(r => r.id === 'ninetales_shadow');
  t.ok('D3 Ninetales (Shadow 92.6 beats 90.9) is a Shadow row', !!nt && nt.name === 'Ninetales (Shadow)' && nt.score === 92.6 && !top.some(r => r.id === 'ninetales'), nt);
  t.ok('D3 every species that is better as a Shadow is a Shadow row', betterShadow.every(k => top.some(r => r.id === k + '_shadow') && !top.some(r => r.id === k)));
  t.ok('D3 a species whose normal form is better stays a normal row (Registeel)', top.some(r => r.id === 'registeel') && !top.some(r => r.id === 'registeel_shadow'));
  const shadowOnly = Object.keys(T).find(k => T[k].tier == null && T[k].shadowTier != null);
  t.ok('D3 a Shadow-only row is listed with its Shadow tier', !shadowOnly || (top.find(r => r.id === shadowOnly + '_shadow') || {}).tier === T[shadowOnly].shadowTier, shadowOnly);
  t.ok('D3 shadow rows resolve a dex', top.filter(r => /_shadow$/.test(r.id)).every(r => r.dex != null), top.filter(r => /_shadow$/.test(r.id) && r.dex == null).map(r => r.id));
  // a Shadow row asks for a Shadow copy in "What to build"
  const rows = makeCtx({ effectiveRosterForMatch: () => [withRanks('Ninetales', [15, 15, 15], { great: { rankPct: 98, evolvesTo: 'Ninetales' } })], leagueTopSpecies: () => nt ? [nt] : [{ name: 'Ninetales (Shadow)', id: 'ninetales_shadow', dex: 38, tier: 'S', score: 92.6 }], freshRank: () => null, evoInfoFor: () => null,
    evalLevelOf: () => ({ level: null }), gradeBaseFor: () => null, cupAllows: () => true }).cupBuildRows('great', null, null, 1500, false);
  // Round 7: a normal copy counts on the Shadow row (its own tier is S) and the row says so; it is still the 'Ninetales (Shadow)' row, never the Shadow itself.
  t.eq('D3 an owned normal Ninetales counts on the Shadow row, flagged as the normal version', rows.map(r => [r.name, r.status === 'GET' ? 'GET' : 'owned', /normal version counts here/.test(r.detail)]), [['Ninetales (Shadow)', 'owned', true]]);
  t.ok('D3 that status is not GET', rows[0] && rows[0].status !== 'GET', rows[0] && rows[0].status);
}

// ---- D4 / D5: isPvpWorthy -------------------------------------------------------------------------------------------
{
  // D4: Little B
  const L = Object.keys(m.PVP_TIER_LITTLE).filter(k => m.resolveDexByName(k.replace(/_/g, ' ')) != null);
  const dead = { rankPct: 0 };
  const best = (name, lk) => { let b = null; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = m.rankPctForLeague(base(name), [a, d, s], lk, false); if (!b || r > b.r) b = { ivs: [a, d, s], r }; } return b.ivs; };
  const nm = k => k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const ctx = makeCtx();
  const worthy = (tierWanted) => { const k = L.find(x => m.PVP_TIER_LITTLE[x].tier === tierWanted && !m.PVP_TIER_LITTLE[x].shadowScore); if (!k) return null; const n = nm(k); const p = withRanks(n, best(n, 'little'), { cp: 480, great: dead, ultra: dead }); return { n, p, w: ctx.isPvpWorthy(p), ready: ctx.gradeMeets(p, 'little', null, 'good') }; };
  const b = worthy('B'), a = worthy('A'), s = worthy('S');
  t.ok('D4 fixture: a best-spread Little tier B species meets the Good grade', !!b && b.ready, b && b.n);
  t.eq('D4 a Little tier B copy is not PvP ready', b && b.w, false);
  t.ok('D4 a Little tier A (or S) copy still is', [a, s].filter(Boolean).every(x => x.ready && x.w === true) && [a, s].some(Boolean), [a && a.n, s && s.n]);
  // D5: Master
  const dialga = withRanks('Dialga', [15, 15, 15], { cp: 4000, great: dead, ultra: dead, little: dead });
  const mb = ctx.masterBestFor(dialga);
  t.ok('D5 fixture: masterBestFor rates a hundo Dialga S or A', !!mb && ['S', 'A'].includes(mb.tier), mb);
  t.eq('D5 a hundo Dialga is PvP ready (Master)', ctx.isPvpWorthy(dialga), true);
  const bad = withRanks('Dialga', [0, 0, 0], { cp: 3000, great: dead, ultra: dead, little: dead });
  t.eq('D5 a 0/0/0 Dialga is not (spread gate)', ctx.isPvpWorthy(bad), false);
  t.eq('D5 estimated IVs never count', makeCtx({ needsAppraisal: () => true }).isPvpWorthy(dialga), false);
  const mewtwo = withRanks('Mewtwo', [15, 15, 15], { cp: 4000, great: dead, ultra: dead, little: dead });
  const mt = ctx.masterBestFor(mewtwo);
  t.eq('D5 a species Master rates B is not ready (readyTierRank)', mt && m.TIER_RANK[mt.tier] > 1 ? ctx.isPvpWorthy(mewtwo) : false, false);
}

// ---- D6: Primal Kyogre / Groudon ------------------------------------------------------------------------------------
{
  t.eq('D6 megaFormsFor stays Mega-only (the Mega energy tracker is untouched)', m.megaFormsFor('kyogre'), []);
  t.ok('D6 primalFormsFor has Kyogre and Groudon', !!m.primalFormsFor && m.primalFormsFor('kyogre').length === 1 && m.primalFormsFor('Groudon')[0].form === 'primal' && m.primalFormsFor('pikachu').length === 0);
  const mega = (roster) => makeCtx({ effectiveRosterForMatch: () => roster, megaEvolveInfoFor: () => null }).megaReadyData(10, 0);
  const ky = withRanks('Kyogre', [15, 15, 15], { cp: 4000 }), gr = withRanks('Groudon', [14, 15, 15], { cp: 4000 });
  const out = mega([ky, gr]);
  t.ok('D6 an owned Kyogre is suggested as Primal Kyogre', out.some(x => x.name === 'Kyogre Primal' && /Primal/.test(x.text) && x.tier), out.map(x => x.name));
  t.ok('D6 so is Groudon', out.some(x => x.name === 'Groudon Primal'));
  t.ok('D6 a Primal has no Mega Energy line', out.filter(x => /Primal/.test(x.name)).every(x => x.cost == null && !/energy/.test(x.text) || /no Mega Energy/.test(x.text)), out.map(x => x.text));
  t.ok('D6 Mega rows are unchanged (an owned Charizard still gets its Mega)', mega([withRanks('Charizard', [15, 15, 15], { cp: 3000 })]).some(x => /^Charizard /.test(x.name)));
  t.eq('D6 nothing owned, nothing suggested', mega([withRanks('Pikachu', [15, 15, 15], { cp: 500 })]).filter(x => /Primal/.test(x.name)), []);
}

// ---- D7: moves vs tier: a "needs TM" note, order unchanged -----------------------------------------------------------
const tmNote = a => { const c = makeCtx(); return c.tmNeedNote ? c.tmNeedNote(a) : null; };
{
  const hundo = (n, o) => withRanks(n, [15, 15, 15], { great: { rankPct: 100, evolvesTo: n }, ...o });
  const a0 = { movesOk: false, missing: ['x'], missingElite: [] };
  t.eq('D7 tmNeedNote: plain TM', tmNote(a0), ' · needs a TM');
  t.eq('D7 tmNeedNote: Elite TM', tmNote({ ...a0, missingElite: ['x'] }), ' · needs an Elite TM');
  t.eq('D7 tmNeedNote: nothing when the moves are right or unchecked', [tmNote({ movesOk: true }), tmNote({ movesOk: null })], ['', '']);
  // the PvP tag: a member without the recommended moves is flagged, one with them is not
  const reg = withRanks('Registeel', [0, 15, 15], { cp: 1490, great: { rankPct: rankOf('Registeel', [0, 15, 15], 'great'), evolvesTo: 'Registeel' } });
  const ctx = makeCtx({ effectiveRosterForMatch: () => [noMoves(reg)] });
  const asm = ctx.pvpAssess(noMoves(reg), 'great');
  t.ok('D7 fixture: a move-less Registeel is assessed with missing moves', !!asm && asm.movesOk === false && asm.missing.length > 0 && asm.tierRank <= 1, asm);
  const gs = ctx.tagGroups();
  const withMember = gs.filter(g => g.members.some(p => p.idx === reg.idx));
  t.ok('D7 fixture: the Registeel is in at least one PvP tag', withMember.length > 0);
  t.ok('D7 the tag lists it under needsTm', withMember.every(g => (g.needsTm || []).includes(String(reg.idx))), withMember.map(g => g.key));
  // the squad
  const a = hundo('Azumarill'), s = hundo('Stunfisk'), g = hundo('Medicham');
  const sq = makeCtx({ effectiveRosterForMatch: () => [noMoves(a), s, g] }).pvpTeamFor('great');
  const mem = sq && sq.members.find(c => c.p.name === 'Azumarill');
  t.ok('D7 fixture: the squad holds the move-less Azumarill', !!mem && mem.a.movesOk === false);
  t.ok('D7 its row would say needs TM', !!mem && /needs (an Elite )?TM|needs a TM/.test(tmNote(mem.a)));
  // order unchanged: copies with their moves still rank first in the pool (SQUAD-WHY-01 / PVPMOVES-01 depend on it)
  t.ok('D7 the pool order still puts recommended-moves copies above tier', /\(y\.a\.movesOk === true\) - \(x\.a\.movesOk === true\)/.test(SRC) && /bySpecies\.values\(\)\]\.sort\(\(x, y\) => \(\(y\.a\.movesOk === true\)/.test(SRC));
}

t.exit();
