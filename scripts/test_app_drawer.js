#!/usr/bin/env node
/**
 * test_app_drawer.js - iPhone app: the tab bar is a floating pill, the menu button opens a side drawer, a sideways swipe
 * moves between tabs but not on a Pokemon row, and a swipe from the left edge goes back. The web page is unchanged.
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
  await web.load(CSV); await web.page.waitForTimeout(1200);
  t.eq('web page: no menu button', await web.page.locator('[data-drawer-open]').count(), 0);
  await web.close();

  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await s.load(CSV); await p.waitForTimeout(1500); await s.set({ tab: 'today' }); await p.waitForTimeout(900);
  const tab = async () => (await s.state()).tab;
  const nav = await p.evaluate(() => { const r = document.querySelector('nav[aria-label=Main]').getBoundingClientRect(); return { left: r.left, right: innerWidth - r.right, below: innerHeight - r.bottom }; });
  t.ok('the tab bar floats clear of the edges', nav.left >= 12 && nav.right >= 12 && nav.below >= 8, nav);
  const swipe = async (x1, y1, x2, y2) => {
    await p.evaluate(([x1, y1, x2, y2]) => {
      const el = document.elementFromPoint(x1, y1) || document.body;
      const touch = (x, y) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(x1, y1)], changedTouches: [touch(x1, y1)] }));
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch(x2, y2)] }));
    }, [x1, y1, x2, y2]);
    await p.waitForTimeout(800);
  };
  // A spot with no field, button or sideways scroller under it: the app rightly ignores swipes that start on those,
  // and which one sits at a fixed point depends on the machine's fonts.
  const y = await p.evaluate(() => {
    for (let y = 400; y > 150; y -= 10) {
      let n = document.elementFromPoint(320, y), free = !!n && !n.closest('select,input,textarea,button,label,[data-swipe-row],nav,[role=dialog]');
      for (; free && n && n !== document.body; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 8 && /auto|scroll/.test(getComputedStyle(n).overflowX)) free = false;
      if (free) return y;
    }
    return 0;
  });
  t.ok('there is a plain spot to swipe on', y > 0, y);
  await swipe(320, y, 100, y + 10);
  t.eq('swipe left goes to the next tab', await tab(), 'roster');
  const row = await p.locator('[data-swipe-row]').first().boundingBox();
  await swipe(row.x + row.width - 5, row.y + 20, row.x - 100, row.y + 22);
  t.eq('a swipe on a Pokemon row stays on the tab', await tab(), 'roster');
  await swipe(8, 400, 200, 405);
  t.eq('a swipe from the left edge goes back', await tab(), 'today');
  await swipe(200, 600, 205, 200);
  t.eq('an up and down swipe does nothing', await tab(), 'today');
  await p.locator('[data-drawer-open]').click(); await p.waitForTimeout(500);
  t.eq('the menu button opens the drawer', await p.locator('[data-drawer]').count(), 1);
  await p.waitForTimeout(300);
  const card = await p.evaluate(() => { const r = document.querySelector('.app-root').getBoundingClientRect(); return { pushed: r.left > innerWidth / 2, nav: getComputedStyle(document.querySelector('nav[aria-label=Main]')).visibility }; });
  t.eq('the screen is pushed aside as a card, without its tab bar', card, { pushed: true, nav: 'hidden' });
  await p.locator('[data-drawer-card]').click(); await p.waitForTimeout(600);
  const back = await p.evaluate(() => [document.querySelector('.app-root').getBoundingClientRect().left, document.documentElement.classList.contains('drawer-open'), document.querySelectorAll('[data-drawer]').length]);
  t.eq('tapping the card puts the screen back', back, [0, false, 0]);
  await p.locator('[data-drawer-open]').click(); await p.waitForTimeout(500);
  t.eq('the current screen is marked in the menu', await p.locator('[data-drawer] [aria-current=page]').allTextContents(), ['Today']);
  await p.locator('[data-drawer]').getByRole('button', { name: 'Collection intel' }).click(); await p.waitForTimeout(1000);
  t.eq('a menu item goes there and closes the drawer', [await tab(), await p.locator('[data-drawer]').count()], ['intel', 0]);
  await p.locator('[data-drawer-open]').click(); await p.waitForTimeout(400);
  await swipe(8, 400, 200, 402);
  t.eq('swipe back closes the drawer first', [await tab(), await p.locator('[data-drawer]').count()], ['intel', 0]);
  // Every item leads to a screen with something on it.
  await p.locator('[data-drawer-open]').click(); await p.waitForTimeout(300);
  const items = await p.locator('[data-drawer] button').allTextContents(); await p.keyboard.press('Escape');
  const blank = [];
  for (const name of items) {
    await p.locator('[data-drawer-open]').click(); await p.waitForTimeout(200);
    await p.locator('[data-drawer]').getByRole('button', { name, exact: true }).click(); await p.waitForTimeout(700);
    const text = await p.evaluate(() => (document.querySelector('[role=main]') || {}).innerText || '');
    if (text.trim().length < 20) blank.push(name);
  }
  t.eq('none of the ' + items.length + ' menu items opens a blank screen', blank, []);
  // The details page: swipe to the next and previous Pokemon of the list it was opened from.
  await s.set({ tab: 'roster' }); await p.waitForTimeout(900);
  await p.locator('[data-swipe-row]').nth(1).click(); await p.waitForTimeout(1200);
  const at = async () => (await s.state()).detailNavIndex;
  const first = await at();
  const box = await p.locator('[aria-label="Pokemon details"]').boundingBox(), mid = Math.round(box.y + 160);
  await swipe(300, mid, 80, mid + 8);
  t.eq('details: swipe left shows the next Pokemon', await at(), first + 1);
  await swipe(80, mid, 300, mid + 6);
  t.eq('details: swipe right shows the previous one', await at(), first);
  await swipe(200, mid, 205, mid + 200);
  t.eq('details: an up and down swipe does not change Pokemon', await at(), first);
  await swipe(8, mid, 220, mid + 4);
  t.eq('details: a swipe from the left edge closes it', !!(await s.state()).detailPoke, false);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
