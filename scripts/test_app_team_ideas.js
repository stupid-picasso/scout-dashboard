#!/usr/bin/env node
/**
 * test_app_team_ideas.js - iPhone app: the Battle screen lists the app's own team and up to two next strongest, which may
 * share Pokemon, for the league that is picked. The web page is unchanged. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

(async () => {
  const web = await session({ feed: false, width: 390, height: 844 });
  await web.load(CSV); await web.page.waitForTimeout(1200); await web.set({ tab: 'pvp', league: 'great' }); await web.page.waitForTimeout(1500);
  t.eq('web page: no team ideas', await web.page.locator('[data-team-ideas]').count(), 0);
  await web.close();

  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await s.load(CSV); await p.waitForTimeout(1500); await s.set({ tab: 'pvp', league: 'great' }); await p.waitForTimeout(2500);
  t.eq('one card of team ideas', await p.locator('[data-team-ideas]').count(), 1);
  const read = () => p.locator('[data-team-idea]').evaluateAll(n => n.map(x => [...x.querySelectorAll('button span:first-child')].map(e => e.textContent)));
  const great = await read(), names = great.flat();
  t.ok('at least one team of three', great.length >= 1 && great.every(x => x.length === 3), great);
  t.eq('no two teams are the same three', new Set(great.map(x => x.slice().sort().join())).size, great.length);
  t.ok('no team has one Pokemon twice', great.every(x => new Set(x).size === 3), great);
  t.eq('each later team says what it shares with team 1', await p.locator('[data-team-idea]').evaluateAll(n => n.slice(1).every(x => /Shares with team 1: |All different from team 1\./.test(x.textContent))), true);
  const first = await p.evaluate(() => window.ScoutApp.pvpTeamFor('great').members.map(m => m.p.name + (m.p.form ? ' (' + m.p.form + ')' : '')));
  t.eq('team 1 is the team the app already picks', great[0], first);
  if (names.length) {
    await p.locator('[data-team-idea] button').first().click(); await p.waitForTimeout(1200);
    t.ok('tapping a name opens that Pokemon', !!(await s.state()).detailPoke);
    await p.evaluate(() => window.ScoutApp.closeDetail()); await p.waitForTimeout(600);
  }
  await s.set({ league: 'master' }); await p.waitForTimeout(2500);
  const master = await read();
  t.ok('another league redraws the card', JSON.stringify(master) !== JSON.stringify(great), { great, master });
  await s.set({ tab: 'today' }); await p.waitForTimeout(900);
  t.eq('not on other screens', await p.locator('[data-team-ideas]').count(), 0);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
