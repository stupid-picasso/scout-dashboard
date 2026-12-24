#!/usr/bin/env node
/**
 * test_r12_screens.js - audit r12, screen defects, on the real page (Chromium).
 * USAGE: node scripts/test_r12_screens.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false, sentenceCase: true });
  const wait = () => s.page.waitForTimeout(500);
  const set = async p => { await s.set(p); await wait(); };
  const text = () => s.page.evaluate(() => document.body.innerText);

  await set({ tab: 'keepreview' });
  t.ok('empty Sort offers an import', await s.page.getByRole('button', { name: /^import roster$/i }).count() > 0 && /No Pokemon yet/i.test(await text()));

  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv'));
  await set({ tab: 'keepreview' });
  const link = await s.page.evaluate(() => {
    const e = [...document.querySelectorAll('[data-sort-queue] summary')][0], p = document.createElement('i');
    p.style.background = 'var(--accent-text)'; e.parentElement.appendChild(p);
    const r = [getComputedStyle(e).color, getComputedStyle(p).backgroundColor]; p.remove(); return r;
  });
  t.eq('a text action is teal', link[0], link[1]);

  for (const [tab, title] of [['home', 'Settings'], ['bulk', 'Bulk update'], ['tools', 'Rename & search'], ['intel', 'Collection intel'], ['progress', 'Progress log']]) {
    await set({ tab });
    t.ok(title + ': titled, with a way back', await s.page.getByRole('heading', { name: title, exact: true }).count() > 0 && await s.page.getByRole('button', { name: /‹ More/ }).count() === 1);
  }
  await set({ tab: 'intel' });
  const intel = await text();
  t.ok('the moves gap is not called PvP-ready', !/PvP-ready but missing/i.test(intel) && /rank, missing moves/i.test(intel));
  t.ok('no empty "Next to appraise"', !/Next to appraise:\s*(\n|$)/i.test(intel));
  await s.page.getByRole('button', { name: /‹ More/ }).click(); await wait();
  t.eq('back returns to More', await s.logic(l => l.state.tab), 'more');

  await set({ tab: 'recommend' });
  t.ok('Transfer names the Review tab', /the Review tab will never suggest/.test(await text()));

  await set({ tab: 'roster' });
  await s.page.locator('[data-swipe-row]').first().click(); await s.page.waitForTimeout(1200);
  const rings = await s.page.evaluate(() => [...document.querySelectorAll('[aria-label="Pokemon details"] circle.om-arc[r="23"]')].map(c => c.getAttribute('stroke')));
  t.ok('the three IV rings share one colour', rings.length === 3 && new Set(rings).size === 1, rings);

  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
