#!/usr/bin/env node
/**
 * test_app_fold.js - iPhone app: the Settings card's resources, evolution items and Mega Energy sections start shut and
 * open on a tap. The web page is unchanged. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

(async () => {
  const web = await session({ feed: false, width: 390, height: 844 });
  await web.load(CSV); await web.page.waitForTimeout(1200); await web.set({ tab: 'home' }); await web.page.waitForTimeout(1200);
  t.eq('web page: nothing folds', await web.page.locator('[data-fold-head]').count(), 0);
  await web.close();

  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await s.load(CSV); await p.waitForTimeout(1500);
  await s.set({ tab: 'home', megaEnergyInventory: { Beedrill: 315, Garchomp: 841 } }); await p.waitForTimeout(1500);
  const heads = p.locator('[data-fold-head]');
  t.ok('resources, evolution items and Mega Energy can fold', await heads.count() >= 3, await heads.allTextContents());
  const hidden = () => p.locator('[data-folded]').evaluateAll(n => n.every(x => !x.offsetParent));
  t.eq('they start shut', await hidden(), true);
  const save = p.getByText(/^save evolution items$/i);
  t.eq('the evolution items button is out of sight', await save.isVisible(), false);
  await heads.filter({ hasText: /evolution items/i }).click(); await p.waitForTimeout(300);
  t.eq('a tap opens that section', await save.isVisible(), true);
  t.eq('and only that one', await p.getByText(/^save resources$/i).isVisible(), false);
  await s.set({ tab: 'today' }); await p.waitForTimeout(600); await s.set({ tab: 'home' }); await p.waitForTimeout(1200);
  t.eq('it stays open after leaving and coming back', await save.isVisible(), true);
  await heads.filter({ hasText: /evolution items/i }).click(); await p.waitForTimeout(300);
  t.eq('a second tap shuts it', await save.isVisible(), false);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
