#!/usr/bin/env node
/**
 * test_meta_switching_model.js - the team / switching part of scripts/build_meta_list.js: a 3v3-style approximation blended into the 1v1
 * meta rating (switchingScores, blendScores, teamFight). A deterministic six-fighter fake simulator is built so that the 1v1 model puts
 * fighter 1 above fighter 5 while the blend (team value, safe swap, closer) puts fighter 5 above fighter 1; the list builder must use the
 * blend. Also: the damage-race arithmetic, hit points carrying over between a team's fights, the shield spend, determinism, and the rank
 * agreement of the committed list (Great and Ultra above the floors of the 1v1-only model, measured 0.463 / 0.489).
 *   node scripts/test_meta_switching_model.js
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const B = require('./build_meta_list');

const t = checker();
const have = typeof B.switchingScores === 'function' && typeof B.blendScores === 'function' && typeof B.teamFight === 'function' && typeof B.fightLeft === 'function';
t.ok('exports: the team / switching functions exist', have);
if (!have) t.exit();

// ---- the damage race (health carries over between a team's fights) ----
{
  // Full-health fight: A wins keeping 0.4 (so it takes 0.6 of its health while killing B): rho 0.6.
  const full = B.fightLeft(0.4, 0, 1, 1), half = B.fightLeft(0.4, 0, 0.5, 1), wounded = B.fightLeft(0.4, 0, 0.5, 0.5);
  t.ok('fightLeft: a full-health win keeps the stored share', Math.abs(full[0] - 0.4) < 1e-9 && full[1] === 0, full);
  t.ok('fightLeft: the same fighter at half health no longer wins (0.6 needed): the opponent keeps health', half[0] === 0 && Math.abs(half[1] - (1 - 0.5 / 0.6)) < 1e-9, half);
  t.ok('fightLeft: against a half-health opponent it wins again (0.3 needed), keeping 0.2', Math.abs(wounded[0] - 0.2) < 1e-9 && wounded[1] === 0, wounded);
  const loss = B.fightLeft(0, 0.25, 1, 1);
  t.ok('fightLeft: a full-health loss leaves the opponent the stored share', loss[0] === 0 && Math.abs(loss[1] - 0.25) < 1e-9, loss);
}
{
  // Two-fighter-deep teams on a fake table: fighter 0 beats 3 keeping 0.4; 1 and 2 beat 3 clean; 3 beats everyone else it meets.
  const T = { '0,3': [0.4, 0], '1,3': [0.9, 0], '2,3': [0.9, 0], '0,4': [0.5, 0], '1,4': [0, 0.5], '2,4': [0, 0.5], '0,5': [0, 0.5], '1,5': [0, 0.5], '2,5': [0, 0.5] };
  const get = (a, b) => T[a + ',' + b] || [0, 0.5];
  const win = B.teamFight(get, [0, 1, 2], [3, 4, 5], [0, 0]);
  t.ok('teamFight: a rating between 0 and 1000', win >= 0 && win <= 1000, win);
  // Same fighter 3 only, three times: the wounded fighter 0 is sent out first and loses to the second copy, so the best-matchup swap decides.
  const get2 = (a, b) => (a === 0 ? [0.4, 0] : [0.9, 0]);
  const r = B.teamFight(get2, [0, 1, 2], [3, 3, 3], [0, 0]);
  t.ok('teamFight: a team that wins every fight scores above 500', r > 500, r);
}

// ---- a fake simulator where the 1v1 order and the blended order differ ----
// T[a][b] = [hit points a keeps, hit points b keeps] at full health; the rating is 500 * (a kept + 1 - b kept), shields do not matter.
const T = [["0/0","0/0.9","0/0.9","0/0.3","0.1/0","0/0.1"],["0.9/0","0/0","0/0.5","0/0.8","0/0.7","0.8/0"],["0.9/0","0.5/0","0/0","0/0.8","0/0.6","0/0"],["0.3/0","0.8/0","0.8/0","0/0","0/0.9","0/0.3"],["0/0.1","0.7/0","0.6/0","0.9/0","0/0","0/0.8"],["0.1/0","0/0.8","0/0","0.3/0","0.8/0","0/0"]]
  .map(r => r.map(c => c.split('/').map(Number)));
const fake = { pvpSimulate: (a, b) => { const [x, y] = T[a.k][b.k]; return { hpA: x, hpB: y, rating: Math.round(500 * (x + 1 - y)) }; } };
const F = [0, 1, 2, 3, 4, 5].map(k => ({ k }));
const base = B.roundRobin(fake, F, 6), sw = B.switchingScores(fake, F, 6), blend = B.blendScores(base, sw);
const rankOf = v => { const o = Array.from(v, (x, i) => i).sort((a, b) => v[b] - v[a]); const r = []; o.forEach((i, k) => { r[i] = k + 1; }); return r; };
t.ok('fake: the 1v1 model puts fighter 1 above fighter 5', base[1] > base[5] + 10, Array.from(base));
t.ok('fake: the blend with team value, safe swap and closer puts fighter 5 above fighter 1', blend[5] > blend[1], Array.from(blend));
t.ok('fake: the two orders differ', JSON.stringify(rankOf(base)) !== JSON.stringify(rankOf(blend)), [rankOf(base), rankOf(blend)]);
t.ok('parts: the three parts have one value per ranked fighter, all finite, the team part within 0..1000, bad at most 0, close within 0..1', ['team', 'bad', 'close'].every(k => sw[k].length === 6 && Array.from(sw[k]).every(Number.isFinite)) && Array.from(sw.team).every(x => x >= 0 && x <= 1000) && Array.from(sw.bad).every(x => x <= 0) && Array.from(sw.close).every(x => x >= 0 && x <= 1), sw);
t.eq('determinism: the same input gives the same scores', JSON.stringify(Array.from(blend)), JSON.stringify(Array.from(B.blendScores(B.roundRobin(fake, F, 6), B.switchingScores(fake, F, 6)))));
t.ok('bounded: a team list is at most SW.teams random teams and three slots', B.SW.teams <= 2000 && B.SW.shields.length <= 3);

// ---- the list builder uses the blend ----
{
  const m = loadMechanics();
  const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'meta_list_fixture.json'), 'utf8'));
  const HOL = 'rankings/holiday/overall/rankings-1500.json', gmBy = {}; FX.gamemaster.pokemon.forEach(p => { gmBy[p.speciesId] = p; });
  const cup = FX.gamemaster.cups.find(c => c.name === 'holiday');
  const pool = B.poolRows(FX.rankings[HOL], gmBy, cup, 1500, B.OPP_MAX), fighters = [], used = [];
  pool.forEach(r => { const f = B.fighterOf(m, r, gmBy); if (f) { fighters.push(f); used.push(r); } });
  const only1v1 = rankOf(B.roundRobin(m, fighters, B.POOL_MAX)), blended = rankOf(B.blendScores(B.roundRobin(m, fighters, B.POOL_MAX), B.switchingScores(m, fighters, B.POOL_MAX)));
  const L = B.buildList({ m, rows: FX.rankings[HOL], gmBy, cupRule: cup, cp: 1500, prev: null, fallback: null });
  const got = used.slice(0, B.POOL_MAX).map(r => L.rows.find(x => x.s === r.speciesId).sim);
  t.eq('buildList: the sim rank is the blended rank', got, blended);
  t.ok('buildList: the fixture list is not just the 1v1 order (the blend changes at least one rank)', JSON.stringify(only1v1) !== JSON.stringify(blended));
}

// ---- the committed list ----
{
  const D = JSON.parse(fs.readFileSync(path.join(path.dirname(__dirname), 'data', 'meta_signals.json'), 'utf8'));
  // 1v1-only model on the 2026-12-18 PvPoke lists: Great 0.463, Ultra 0.489, Little 0.698, Master 0.885, Holiday 0.646 (0.595 on 2026-12-24).
  const ABOVE = { great: 0.463, ultra: 0.489 }, KEEP = { little: 0.688, master: 0.875, 'cup:holiday@1500': 0.585 };
  Object.keys(ABOVE).forEach(k => t.ok('file: ' + k + ' rank correlation is above the 1v1-only model (' + ABOVE[k] + ')', D.leagues[k] && D.leagues[k].rho > ABOVE[k], D.leagues[k] && D.leagues[k].rho));
  Object.keys(KEEP).forEach(k => t.ok('file: ' + k + ' did not drop by more than 0.01 against the 1v1-only model', !D.leagues[k] || D.leagues[k].rho >= KEEP[k], D.leagues[k] && D.leagues[k].rho));
}
t.exit();
