#!/usr/bin/env node
/**
 * test_app_fab_typing.js - iPhone app: the floating chat button hides while a text field has the keyboard, so it cannot
 * cover what is being typed, and comes back afterwards. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

(async () => {
  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await s.load(CSV); await p.waitForTimeout(1500);
  await s.set({ tab: 'roster' }); await p.waitForTimeout(1000);
  const fab = p.locator('[data-chat-fab]');
  t.eq('the chat button is there', await fab.isVisible(), true);
  await p.locator('[data-bottom-search]').focus(); await p.waitForTimeout(200);
  t.eq('typing in the search box: gone', await fab.isVisible(), false);
  await p.locator('[data-bottom-search]').blur(); await p.waitForTimeout(200);
  t.eq('keyboard closed: back', await fab.isVisible(), true);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
