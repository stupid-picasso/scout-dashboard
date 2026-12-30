#!/usr/bin/env node
/**
 * test_app_blocked.js - iPhone app: a species the game has switched off in GO Battle League (the feed's gblBlocked, or the
 * first list before a feed has one) is in no team and not in the Meta list; it comes back when the list drops it. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

(async () => {
  const s = await session({ feed: false, width: 402, height: 874, init: () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; } });
  await s.load(CSV); await s.page.waitForTimeout(2500);
  const look = feed => s.logic((l, feed) => {
    if (feed) l.setState({ feed });
    const rows = l.pvpMetaRows('great', null, null, 1500).map(r => r.name), ideal = l.pvpIdealSquad('great', null, null, 1500);
    const pool = [{ p: { name: 'Mimikyu' }, sp: 'mimikyu|', mu: { counters: [], matchups: [] } }, { p: { name: 'Vigoroth' }, sp: 'vigoroth|', mu: { counters: [], matchups: [] } }];
    window.ScoutSquad.legal(l, null, null, 'great', pool);
    return { meta: rows.includes('Mimikyu'), ideal: ideal.members.some(m => /mimikyu/i.test(m.name)), own: pool.map(r => r.p.name), rows: rows.length };
  }, feed);
  const before = await look(null);
  t.eq('switched off: not in the Meta list, the ideal team or your own', [before.meta, before.ideal, before.own], [false, false, ['Vigoroth']]);
  t.ok('the Meta list is still there', before.rows > 20, before.rows);
  const feed = species => ({ events: [], gbl: [], fetchedAt: '2030-01-01T00:00:00Z', gblBlocked: { species } });
  const after = await look(feed([])); await s.page.waitForTimeout(500);
  t.eq('the game switches it back on: it returns', [after.meta, after.own], [true, ['Mimikyu', 'Vigoroth']]);
  await look(feed(['vigoroth']));
  await s.set({ tab: 'pvp' }); await s.page.waitForTimeout(2500);
  const line = await s.page.evaluate(() => { const x = document.querySelector('[data-gbl-blocked]'); return x ? x.textContent : ''; });
  t.eq('the Battle screen says who is left out', line, 'Switched off by the game for now, so left out of every team: Vigoroth.');
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
