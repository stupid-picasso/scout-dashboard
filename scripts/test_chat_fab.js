#!/usr/bin/env node
/**
 * test_chat_fab.js - in the iPhone app the chat button floats: it replaces the header button, stays between the header and
 * the tab bar, drags to either side and remembers it, and a tap (not a drag) opens the chat. The web page keeps the header
 * button. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

const open = async init => {
  const s = await session(Object.assign({ feed: false, width: 390, height: 844 }, init ? { init } : {}));
  await s.load(CSV); await s.page.waitForTimeout(1500);
  await s.set({ tab: 'roster' }); await s.page.waitForTimeout(800);
  return s;
};
const where = s => s.page.evaluate(() => [...document.querySelectorAll('button[aria-label="Ask the Professor"]')].map(b => {
  const r = b.getBoundingClientRect(), h = document.querySelector('.app-header').getBoundingClientRect(), n = document.querySelector('nav[aria-label=Main]').getBoundingClientRect();
  return r.width ? { fab: b.hasAttribute('data-chat-fab'), x: r.left, y: r.top, w: r.width, clear: r.top >= h.bottom && r.bottom <= n.top, inside: r.left >= 0 && r.right <= innerWidth } : null;
}).filter(Boolean));

(async () => {
  const web = await open();
  const w = await where(web);
  t.ok('web page: one chat button, in the header', w.length === 1 && !w[0].fab, w);
  await web.close();

  const s = await open(native), p = s.page;
  let f = await where(s);
  t.ok('app: one chat button and it floats', f.length === 1 && f[0].fab && f[0].w >= 44, f);
  t.ok('it is between the header and the tab bar, on screen', f[0] && f[0].clear && f[0].inside, f);
  await p.mouse.move(f[0].x + 28, f[0].y + 28); await p.mouse.down(); await p.mouse.move(60, 300, { steps: 8 }); await p.mouse.up();
  await p.waitForTimeout(400);
  f = await where(s);
  t.ok('dragged, it snaps to the left edge', f[0].x === 12 && f[0].clear, f);
  t.ok('a drag does not open the chat', !(await s.state()).chatOpen);
  t.ok('its place is remembered', /"side":"left"/.test(await p.evaluate(() => localStorage.getItem('scout.fab.v1') || '')));
  await p.mouse.move(f[0].x + 28, f[0].y + 28); await p.mouse.down(); await p.mouse.move(40, 5000, { steps: 4 }); await p.mouse.up();
  await p.waitForTimeout(400);
  t.ok('it cannot be dragged under the tab bar', (await where(s))[0].clear);
  // A toast over the same spot stays on top: its buttons must be tappable.
  const under = await p.evaluate(() => {
    const fab = document.querySelector('[data-chat-fab]'), r = fab.getBoundingClientRect(), toast = document.createElement('div');
    toast.className = 'ios-toast'; toast.style.cssText = 'left:0;right:0;margin:0;max-width:none;animation:none;top:' + (r.top - 10) + 'px;bottom:auto;height:' + (r.height + 20) + 'px';
    document.querySelector('.app-root').appendChild(toast);
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); toast.remove();
    return hit === toast;
  });
  t.ok('a toast stacks above the button', under);
  await p.locator('[data-chat-fab]').click(); await p.waitForTimeout(700);
  t.ok('a tap opens the chat', (await s.state()).chatOpen === true);
  t.eq('the button is gone while the chat is open', (await where(s)).length, 0);
  await s.set({ chatOpen: false }); await p.waitForTimeout(500);
  t.eq('and back when it closes', (await where(s)).length, 1);
  await s.set({ tab: 'home' }); await p.waitForTimeout(500);
  t.eq('no button on the settings screen, as before', (await where(s)).length, 0);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
