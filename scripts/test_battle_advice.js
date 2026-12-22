#!/usr/bin/env node
/**
 * test_battle_advice.js - Battle tab advice:
 *   1. The Master League squad is built from ranks worked out from the IVs (no stored Master rank exists).
 *   2. Your own Mimikyu / Cramorant are simulated as that species (Disguise, Gulp Missile).
 *   3. A saved team is named after its league or cup, and a Season tab with no live cup builds no team.
 *   4. The raid boss name resolves Mega / Primal / regional names, and never keeps the previous boss's types.
 *   5. Raid counters include Mega and Primal forms.
 *   6. Max: copies with Dynamax evidence rank first; species-only copies are labelled; one planner row per species and type.
 *   7. The raid results sit under the boss field, the Max planner after them.
 * Methods are extracted from Scout Dashboard.dc.html and run against the real pokemon-mechanics.js.
 *   node scripts/test_battle_advice.js     (BATTLE_SRC / BATTLE_MECH run it against another copy)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.BATTLE_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(process.env.BATTLE_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
  return vctx.window.PokemonMechanics;
})();
const t = checker();

function method(name) {
  const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
function make(names, roster, extra, mech) {
  const ctx = { mechanics: mech || m, state: { pvpMaxLevel: 50, roster, typeTable: {}, moveDB: {}, savedTeams: [] }, _rmemo: (tag, o, k, fn) => fn() };
  ctx.setState = p => Object.assign(ctx.state, p);
  names.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: () => false, isShadow: p => !!p.shadow, isPurified: () => false, ivsOf: p => [p.atkIV, p.defIV, p.staIV],
    baseStatsOf: p => m.BASE_STATS[p.dex], typesOf: p => m.speciesInfo(p.name, p.form).types, evalLevelOf: p => ({ level: p.level || 40, exact: true }), haptic: () => {}
  }, extra || {});
  return ctx;
}
const mon = (name, o) => ({ idx: name + (o && o.tag || ''), name, dex: m.resolveDexByName(name), atkIV: 15, defIV: 15, staIV: 15, cp: 3000, ...o });
const tryRun = fn => { try { return fn(); } catch (e) { return 'threw: ' + e.message; } };

// 1: Master squad
{
  const roster = ['Metagross', 'Kyogre', 'Lunala', 'Xerneas'].map(n => mon(n, { quickMove: 'x' }));
  const names = ['keepRules', 'gradeLimits', 'pvpCapOf', 'atCap', 'pvpFormName', 'pvpAssess', '_pvpAssessRaw', 'moveKey', 'leagueUsable', 'leagueBand', 'inBand', 'masterRankFor', 'withMasterRank', 'pvpTeamFor', 'pvpSimMu'];
  const team = tryRun(() => make(names, roster, { needsEliteTM: () => false, tmNeedNote: () => '' }).pvpTeamFor('master'));
  t.ok('1 a Master squad of three is built from the roster', !!team && Array.isArray(team.members) && team.members.length === 3, team && (team.members ? team.members.map(c => c.p.name) : team));
}

// 2: Disguise
{
  const ids = [];
  const spy = Object.assign({}, m, { pvpSimulate: (a, b, x, y) => { ids.push(a.id); return m.pvpSimulate(a, b, x, y); } });
  const p = mon('Mimikyu', { quickMove: 'Shadow Claw', chargeMove: 'Play Rough', chargeMove2: 'Shadow Sneak', great: { rankPct: 95, evolvesTo: 'Mimikyu' } });
  const ctx = make(['pvpSimMu', 'gradeBaseFor', 'pvpFormName'], [p], {}, spy);
  tryRun(() => ctx.pvpSimMu(p, 'great'));
  t.eq('2 the simulator is told the fighter is a Mimikyu', ids[0], 'mimikyu');
}

// 3: saved team names, no team without a live cup
{
  const ctx = make(['saveTeam'], []);
  const team = (league, extra) => ({ league, members: [{ p: mon('Azumarill', { tag: league + (extra && extra.cupName || '') }) }], ...extra });
  tryRun(() => { ctx.saveTeam(team('little')); ctx.saveTeam(team('great', { cupName: 'Holiday Cup' })); ctx.saveTeam(team('great')); ctx.saveTeam(team('master')); });
  t.eq('3 names follow the league or cup', ctx.state.savedTeams.map(x => x.name.replace(/ \d{4}-\d\d-\d\d$/, '')), ['Little Cup team', 'Holiday Cup team', 'Great team', 'Master team']);
  t.ok('3 the season cup is passed to the save, and no live cup means no team', /saveTeam\(seasonDef && teamRaw \? \{ \.\.\.teamRaw, cupName: seasonDef\.name \}/.test(SRC) && /league === 'season' && !seasonDef \? \(\) => false/.test(SRC));
}

// 4: raid boss typing
{
  const ctx = make(['setRaidBossName', 'raidBossTarget', 'toggleRaidType'], []);
  const types = n => { ctx.setRaidBossName(n); return (ctx.state.raidBossTypes || []).join('/'); };
  ctx.state.raidBossTypes = [];
  t.eq('4 Mega Gardevoir', types('Mega Gardevoir'), 'Psychic/Fairy');
  t.eq('4 Mega Skarmory', types('Mega Skarmory'), 'Steel/Flying');
  t.eq('4 Primal Kyogre', types('Primal Kyogre'), 'Water');
  t.eq('4 Alolan Exeggutor', types('Alolan Exeggutor'), 'Grass/Dragon');
  t.eq('4 Landorus (Therian)', types('Landorus (Therian)'), 'Ground/Flying');
  t.eq('4 Shadow Dialga', types('Shadow Dialga'), 'Steel/Dragon');
  types('Kyogre');
  t.eq('4 an unknown name drops the previous boss\'s types', types('Mega Zzz'), '');
  ctx.toggleRaidType('Fire');
  t.eq('4 types picked by hand stay while the name is unknown', types('Mega Zzzz'), 'Fire');
  t.ok('4 the screen says the boss is not recognised', /raidBossHint: [^\n]*not recognised/.test(SRC) && /\{\{ raidBossHint \}\}/.test(SRC));
}

// 5: Mega attackers
{
  const moves = { quickMove: 'Confusion', chargeMove: 'Psychic' };
  const roster = [mon('Gardevoir', { ...moves, tag: 'a' }), mon('Gardevoir', { ...moves, tag: 'b', atkIV: 10 }), mon('Alakazam', { ...moves, shadow: true })];
  const ctx = make(['raidCounters', 'lookupMove', 'moveKey'], roster);
  ctx.state.raidBossTypes = ['Fighting'];
  const rows = tryRun(() => ctx.raidCounters()) || [];
  t.eq('5 one Mega Gardevoir row, from the best copy', rows.filter(r => r.mega === 'Mega Gardevoir').map(r => r.p.idx), ['Gardevoira']);
  t.ok('5 it out-damages the plain copy, which is still listed', rows[0] && rows[0].mega === 'Mega Gardevoir' && rows.some(r => !r.mega && r.p.idx === 'Gardevoira') && rows[0].dps > rows.find(r => !r.mega && r.p.idx === 'Gardevoira').dps);
  t.ok('5 a Shadow copy cannot Mega evolve', !rows.some(r => r.mega === 'Mega Alakazam'));
}

// 6: Max evidence
{
  const roster = [mon('Hydreigon', { tag: '1' }), mon('Hydreigon', { tag: '2' }), mon('Snorlax', { dynamax: true }), mon('Machamp', { dynamax: true })];
  const score = { Hydreigon1: 900, Hydreigon2: 800, Snorlax: 300, Machamp: 200 };
  const info = () => ({ moveType: 'Dark', gmax: false, level: 1, guard: 0, spirit: 0, levelsKnown: false, power: 250, moveName: 'Max Darkness' });
  const names = ['maxConfirmed', 'confirmedFirst', 'maxPlanner', 'maxParty'];
  const ctx = make(names, roster, {
    isMaxCapable: () => true, maxInfoFor: info, keepContext: () => ({}), keepReasons: () => ['x'], candyStockFor: () => null, maxCostFor: () => null,
    maxAttackers: () => roster.map(p => ({ p, info: info(), r: { damage: score[p.idx], hp: 100, def: score[p.idx], score: score[p.idx] }, eff: 1, incoming: 1 })).sort((a, b) => b.r.score - a.r.score)
  });
  ctx.mechanics = Object.assign({}, m, { maxRating: (base, ivs, lvl) => ({ score: 0, damage: 0, hp: 1, def: 1 }) });
  const pl = tryRun(() => ctx.maxPlanner()) || {};
  const planned = (pl.rows || []).map(r => r.c.p.idx);
  t.eq('6 planner: confirmed copies first, one row per species and type', planned, ['Snorlax', 'Machamp', 'Hydreigon1']);
  t.eq('6 party: confirmed attackers first', (tryRun(() => ctx.maxParty(['Water']).members.map(x => x.r.p.idx))), ['Snorlax', 'Machamp', 'Hydreigon1']);
  t.ok('6 the species list alone is not evidence; a scanned Max level is', !!ctx.maxConfirmed && !ctx.maxConfirmed(roster[0]) && ctx.maxConfirmed({ maxAttackLevel: 1 }));
  t.ok('6 unconfirmed rows are labelled and can be confirmed', /'CHECK'/.test(SRC) && /pr\.onConfirm/.test(SRC) && /Not confirmed it can Dynamax/.test(SRC));
}

// 7: layout
{
  const at = s => SRC.indexOf(s);
  const boss = at('placeholder="Boss name'), top = at('{{ raidTopHas }}'), list = at('{{ raidHasBoss }}'), plan = at('<sc-if value="{{ maxPlan }}"');
  t.ok('7 boss field, then results, then the Max planner', boss > 0 && boss < top && top < list && list < plan, [boss, top, list, plan]);
}

t.exit();
