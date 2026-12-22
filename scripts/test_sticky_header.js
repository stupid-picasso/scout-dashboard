#!/usr/bin/env node
/** test_sticky_header.js - scrolled, the header stays below the status bar and the PvP league row sits right under it, in both scroll modes.
 *  Run: node scripts/test_sticky_header.js [index.html] */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false, width: 402, height: 874 });
  const cdp = await s.page.context().newCDPSession(s.page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 34 } });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  await s.set({ tab: 'pvp' }); await s.page.waitForTimeout(900);
  for (const mode of ['classic', 'app shell']) {
    await s.page.evaluate(m => document.documentElement.classList.toggle('shell', m === 'app shell'), mode);
    await s.page.waitForTimeout(900);
    const g = await s.page.evaluate(() => {
      const root = document.querySelector('.app-root'), shell = document.documentElement.classList.contains('shell');
      const sc = shell ? root : document.scrollingElement;
      const pad = document.createElement('div'); pad.style.height = '3000px'; root.insertBefore(pad, document.querySelector('.ios-nav'));
      sc.scrollTop = 700;
      const h = document.querySelector('.app-header').getBoundingClientRect(), c = document.querySelector('.sub-sticky, [data-scroller][style*="sticky"]').getBoundingClientRect();
      const out = { y: sc.scrollTop, headerTop: Math.round(h.top), gap: Math.round(c.top - h.bottom) };
      pad.remove(); sc.scrollTop = 0; return out;
    });
    t.ok(mode + ': the page scrolled', g.y > 300, g);
    t.eq(mode + ': header stays below the status bar', g.headerTop, 62);
    t.ok(mode + ': league row sits right under the header', g.gap >= -8 && g.gap <= 2, g);
  }
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
