#!/usr/bin/env node
/**
 * test_sim_pools.js - Little Cup and Master League have a simulator pool, so their squads are simulated like Great and Ultra.
 *     node scripts/test_sim_pools.js
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const { m } = loadMechanicsContext();
const t = checker();

for (const k of ['little', 'master']) {
  t.eq(k + ': 60 pool rows from PvPoke', m.LEAGUES[k].sim.length, 60);
  t.ok(k + ': most of them can be built', m.pvpSimPool(k).length >= 45, m.pvpSimPool(k).length);
}
const lazy = (fs.readFileSync(path.join(ROOT, 'pokemon-mechanics.js'), 'utf8').match(/^\/\/ LAZY-BLOCKS:(.*)$/m) || [, ''])[1];
t.ok('both pools load lazily', /PVP_SIM_LITTLE/.test(lazy) && /PVP_SIM_MASTER/.test(lazy), lazy);

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(ROOT, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false });
  await s.load(path.join(ROOT, 'scripts', 'fixtures', 'qa_roster.csv'));
  // The roster has no Little Cup team: add one from whatever the current Little Cup table rates, so a data refresh cannot remove it.
  const little = Object.keys(m.PVP_TIER_LITTLE).filter(n => /^[a-z]+$/.test(n) && /^[SAB]$/.test(m.PVP_TIER_LITTLE[n].tier) && m.resolveDexByName(n)).slice(0, 8);
  const mons = little.map((n, i) => ({ idx: 'lc' + i, name: n[0].toUpperCase() + n.slice(1), dex: m.resolveDexByName(n), cp: 495, hp: 60, atkIV: 0, defIV: 15, staIV: 15, ivAvg: 67, lvlMin: 15, lvlMax: 15, ivMeasured: true, great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 99, evolvesTo: n[0].toUpperCase() + n.slice(1) }, scanDate: new Date().toISOString().slice(0, 10) }));
  await s.set({ addedPokemon: mons });
  for (const k of ['little', 'master']) {
    await s.set({ tab: 'pvp', league: k, pvpView: 'teams' }); await s.page.waitForTimeout(1500);
    const card = await s.page.evaluate(() => (document.querySelector('[data-squad-card]') || {}).innerText || '');
    t.ok(k + ': the squad card is simulated, with roles and a shields grid', /simulated matchups/.test(card) && /LEAD/.test(card) && /Opponent/.test(card), card.slice(0, 300));
  }
  t.ok('no page errors', !(s.errors || []).length, s.errors);
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
