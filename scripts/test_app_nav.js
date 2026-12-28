#!/usr/bin/env node
/**
 * test_app_nav.js - iPhone app navigation: the bars fold on scroll down and come back, the Box search sits at the bottom
 * and filters the list, holding a tab grows a menu of shortcuts (a tap still just switches), and the web page is unchanged.
 * Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

(async () => {
  const web = await session({ feed: false, width: 390, height: 844 });
  await web.load(CSV); await web.page.waitForTimeout(1200); await web.set({ tab: 'roster' }); await web.page.waitForTimeout(600);
  t.eq('web page: no bottom search', await web.page.locator('[data-bottom-search]').count(), 0);
  await web.close();

  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await s.load(CSV); await p.waitForTimeout(1500); await s.set({ tab: 'roster' }); await p.waitForTimeout(900);
  const field = p.locator('[data-bottom-search]'), rows = () => p.locator('[data-swipe-row]').count();
  const gap = await p.evaluate(() => document.querySelector('nav[aria-label=Main]').getBoundingClientRect().top - document.querySelector('[data-bottom-search]').getBoundingClientRect().bottom);
  t.ok('Box: the search field sits just above the tab bar', gap >= 0 && gap <= 16, gap);
  const all = await rows();
  await field.fill('Gar'); await p.waitForTimeout(900);
  const few = await rows();
  t.ok('typing there filters the list (' + all + ' to ' + few + ')', few > 0 && few < all);
  await field.fill(''); await p.waitForTimeout(900);
  t.eq('clearing it shows the list again', await rows(), all);
  // Around the keyboard the tab bar can be measured high on the screen; the field must not follow it there.
  const at = () => p.evaluate(() => Math.round(document.querySelector('[data-bottom-search]').getBoundingClientRect().bottom));
  const home = await at();
  await p.evaluate(() => { document.querySelector('nav[aria-label=Main]').style.transform = 'translateY(-300px)'; document.querySelector('.app-root').appendChild(document.createElement('i')); });
  await p.waitForTimeout(400);
  t.eq('a tab bar measured high up does not drag the search field with it', await at(), home);
  await p.evaluate(() => { document.querySelector('nav[aria-label=Main]').style.transform = ''; });
  const clear = await p.evaluate(() => document.querySelector('[data-chat-fab]').getBoundingClientRect().bottom <= document.querySelector('[data-bottom-search]').getBoundingClientRect().top);
  t.ok('the chat button stays above it', clear);
  const small = () => p.evaluate(() => document.documentElement.classList.contains('nav-small'));
  // A slow machine may still be drawing the list: wait for something to scroll, then for the fold itself.
  const until = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
  const nums = () => p.evaluate(() => ({ y: Math.round(scrollY), height: document.documentElement.scrollHeight, classes: document.documentElement.className }));
  await until(() => document.documentElement.scrollHeight > innerHeight + 1500);
  // Scroll the page itself: the cloud browser dropped a simulated mouse wheel, and the module reacts to any scroll.
  await p.evaluate(() => window.scrollTo(0, 700));
  t.ok('scrolling down folds the bars', await until(() => document.documentElement.classList.contains('nav-small')), await nums());
  await p.evaluate(() => window.scrollTo(0, 400));
  t.ok('scrolling up brings them back', await until(() => !document.documentElement.classList.contains('nav-small')), await nums());
  const tab = async name => { const b = await p.locator('nav[aria-label=Main] button').filter({ hasText: name }).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  let [x, y] = await tab('Battle');
  await p.mouse.click(x, y); await p.waitForTimeout(700);
  t.eq('a tap switches tab and opens no menu', await p.locator('[data-tab-menu]').count(), 0);
  t.eq('the bottom search is for Box only', await field.count(), 0);
  const was = (await s.state()).tab;
  [x, y] = await tab('Box');
  await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); await p.waitForTimeout(300);
  t.eq('holding grows a menu and stays on the tab', [await p.locator('[data-tab-menu]').count(), (await s.state()).tab], [1, was]);
  await p.getByRole('menuitem', { name: 'Transfer' }).click(); await p.waitForTimeout(700);
  t.eq('a shortcut goes there and closes the menu', [(await s.state()).tab, await p.locator('[data-tab-menu]').count()], ['recommend', 0]);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
