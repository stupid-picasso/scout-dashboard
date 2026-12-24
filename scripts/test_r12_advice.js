#!/usr/bin/env node
/**
 * test_r12_advice.js - r12 package 4, on the real page (Chromium): power-up advice, Darmanitan in the Love Cup list, the Catch Cup date note,
 * the cut-list headline's reasons, Pumpkaboo heights and Deoxys formes.
 * USAGE: node scripts/test_r12_advice.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const { execFileSync } = require('child_process');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();
  await s.page.waitForFunction(() => window.PokemonLazy);
  const wait = (ms = 800) => s.page.waitForTimeout(ms);

  // Power-up advice: a copy ready for Great is not sent to Ultra; plans that need XL candy come last.
  const pu = await s.logic(l => {
    const ids = () => l.renderVals().powerUpList.map(x => String(x.idx));
    const a = ids(), first = a[0];
    const real = { best: l.bestLeagueInfo, as: l.pvpAssess, band: l.inBand, cost: l.powerUpCostFor };
    l.bestLeagueInfo = () => ({ label: 'ULTRA', rankPct: 99 });
    l.powerUpCostFor = p => ({ cost: { xlCandy: String(p.idx) === first ? 50 : 0 }, costLine: 'c', evoLine: '', short: [] });
    l.inBand = () => false;
    const xl = ids();
    l.inBand = (p, k) => String(p.idx) === first && k === 'great';
    l.pvpAssess = (p, k) => (String(p.idx) === first && k === 'great' ? { tierRank: 0, rank: 99 } : real.as.call(l, p, k));
    l.powerUpCostFor = () => ({ cost: { xlCandy: 0 }, costLine: 'c', evoLine: '', short: [] });
    const ready = ids();
    Object.assign(l, { bestLeagueInfo: real.best, pvpAssess: real.as, inBand: real.band, powerUpCostFor: real.cost });
    return { a, first, xl, ready };
  });
  t.ok('there are power-up cards', pu.a.length > 1, pu);
  t.ok('the XL plan is listed after the others', pu.xl.indexOf(pu.first) === pu.xl.length - 1 || !pu.xl.includes(pu.first), pu);
  t.ok('a ready Great copy is not pushed into Ultra', !pu.ready.includes(pu.first), pu);

  // Love Cup: the game master's "standard" form is the normal one.
  const packed = JSON.parse(execFileSync('python3', ['-c', 'import json,sys; sys.path.insert(0,"scripts"); import update_events_gbl as u; print(json.dumps(u.pack_species([{"id":"DARMANITAN","forms":["DARMANITAN_STANDARD","DARMANITAN_GALARIAN_STANDARD"]}])))'], { cwd: REPO, encoding: 'utf8' }));
  t.ok('the feed list allows a normal and a Galarian Darmanitan', await s.logic((l, allow) => ['', 'Galarian'].every(f => l.cupAllowsSpecies({ allow }, 'Darmanitan', f, [])), packed), packed);

  // Catch Cup with unknown dates: the team builder says so.
  await s.set({ feed: { updatedAt: '2026-12-24T00:00:00Z', events: [], gbl: [{ start: '2020-01-01T00:00:00Z', end: '2099-01-01T00:00:00Z', season: 'Test', leagues: [{ name: 'Test Catch Cup', cp: 1500, rules: [], cup: { caughtWindowUnknown: true } }] }] }, tab: 'pvp', league: 'season', seasonSel: 'Test Catch Cup' });
  await wait();
  const line = await s.logic(l => l.renderVals().seasonLine);
  t.ok('the season line says catch dates are not checked', /Catch dates NOT checked/.test(line), line);

  // Cut list: the headline counts what was kept from the weakest, and the numbers add up.
  const cut = await s.logic(l => {
    const star = l.starsOf; l.starsOf = () => 3; l._memoStore = {}; l._cutSum = null;
    l.state.cutTarget = 1;
    const head = l.renderVals().cutPlan.headline, over = l.effectiveRosterForMatch().length - 1;
    l.starsOf = star; l._memoStore = {}; l._cutSum = null;
    return { head, over };
  });
  const m = cut.head.match(/Only (\d+) can be cut\. Of the (\d+) weakest, (\d+) are 3-star or better and (\d+) are locked/);
  t.ok('the headline gives the real reasons', !!m && +m[2] === cut.over && +m[3] > 0 && +m[1] + +m[3] + +m[4] === cut.over, cut);

  // Pumpkaboo and Gourgeist come in four sizes: a larger one is not an impossible height.
  const size = await s.page.evaluate(() => { const M = window.PokemonMechanics, v = (d, h) => { const i = M.sizeInfoFor(d, '', h); return i ? i.valid : null; }; return [v(710, 0.66), v(710, 0.79), v(711, 1.7), v(710, 3), v(710, 0.3)]; });
  t.eq('larger sizes are unknown, not impossible', size, [null, null, null, false, true]);

  // Deoxys: stored Attack, but CP, HP and IVs fit only Defense.
  const fm = await s.logic(l => l.formMismatchOf({ name: 'Deoxys', dex: 386, form: 'attack', cp: 1576, hp: 100, atkIV: 12, defIV: 12, staIV: 13, ivMeasured: true }));
  t.ok('the wrong Deoxys forme is flagged', !!fm && fm.form === 'defense', fm);

  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
