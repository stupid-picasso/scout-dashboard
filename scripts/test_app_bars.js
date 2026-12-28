#!/usr/bin/env node
/**
 * test_app_bars.js - iPhone app: scrolling down keeps the Pokemon count and the tab names, hides the empty bottom search and
 * leaves the chat button low; the search stays while it holds text. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

(async () => {
  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await s.load(CSV); await p.waitForTimeout(1500); await s.set({ tab: 'roster' }); await p.waitForTimeout(900);
  const field = p.locator('[data-bottom-search]');
  const until = fn => p.waitForFunction(fn, null, { timeout: 10000 }).then(() => true, () => false);
  const shown = () => p.evaluate(() => {
    const on = n => !!n && n.offsetHeight > 2 && getComputedStyle(n).opacity !== '0';
    return { count: on(document.querySelector('.app-header .app-title+div')), names: [...document.querySelectorAll('nav[aria-label=Main] button>span:last-child')].filter(on).length };
  });
  const scroll = async y => { await p.evaluate(v => window.scrollTo(0, v), y); await p.waitForTimeout(600); };
  const fabTop = () => p.evaluate(() => Math.round(document.querySelector('[data-chat-fab]').getBoundingClientRect().top));
  const low = await fabTop();
  await until(() => document.documentElement.scrollHeight > innerHeight + 1500);
  await scroll(900);
  t.eq('scrolled down: count and all five tab names stay', await shown(), { count: true, names: 5 });
  t.eq('the empty search is out of the way', await field.isVisible(), false);
  await p.evaluate(() => window.ScoutFab.place());
  t.ok('the chat button does not jump to the top', await fabTop() >= low, [low, await fabTop()]);
  await scroll(500);
  t.eq('scrolling up brings the search back', await field.isVisible(), true);
  await field.fill('a'); await field.blur(); await p.waitForTimeout(900);
  await scroll(0); await scroll(900);
  t.eq('a search with text stays, so the filter is never hidden', await field.isVisible(), true);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
