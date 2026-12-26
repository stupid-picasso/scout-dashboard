#!/usr/bin/env node
/**
 * test_nav_shell.js - the five-tab shell: Today, Box, Sort, Battle, More. Every earlier screen is still one tap on a tab plus one tap on a
 * segment (or a More row) away, the tab that holds the screen is marked current, and Import and the promo codes live on More.
 * Needs playwright (PW_CHROMIUM to point at a browser). Run: node scripts/test_nav_shell.js [index.html]
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false, width: 390, height: 844 });
  const page = s.page;
  const bar = () => page.evaluate(() => [...document.querySelectorAll('nav[aria-label=Main] button')].map(b => b.lastElementChild.textContent.trim()));
  const at = () => page.evaluate(() => { const l = window.__qaFindLogic(); const cur = [...document.querySelectorAll('nav[aria-label=Main] button[aria-current=page]')].map(b => b.lastElementChild.textContent.trim());
    return [l.state.tab, cur.join(), [...document.querySelectorAll('.seg button[aria-pressed=true]')].map(b => b.textContent.trim()).join()]; });
  const tap = async (sel, name) => { const b = page.locator(sel).filter({ hasText: name }); if (!(await b.count())) return false; await b.first().click(); await page.waitForTimeout(200); return true; };

  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  t.eq('the tab bar is Today, Box, Import, Battle, More', await bar(), ['Today', 'Box', 'Import', 'Battle', 'More']);

  const HUBS = { Box: [['Pokemon', 'roster'], ['Ditto', 'dittorank']], Import: [['Scan screen', 'scan'], ['Photos and video', 'media'], ['Files and backup', 'files'], ['Confirm maybes', 'bulk']], Battle: [['PvP', 'pvp'], ['Raids & Max', 'raid'], ['Attackers', 'attackers']] };
  for (const [hub, segs] of Object.entries(HUBS)) {
    for (const [seg, tab] of segs) {
      const ok = await tap('nav[aria-label=Main] button', hub) && await tap('.seg button', seg);
      t.eq(hub + ' > ' + seg + ' opens its screen, with tab and segment marked', ok ? await at() : null, [tab, hub, seg]);
    }
  }
  for (const [seg, tab] of [['Review', 'keepreview'], ['Transfer', 'recommend'], ['Tag', 'tools']]) {
    const ok = await tap('nav[aria-label=Main] button', 'Box') && await tap('.seg button', 'Clean up') && await tap('.seg2[aria-label="Clean up"] button', seg);
    t.eq('Box > Clean up > ' + seg + ' opens its screen', ok ? (await at()).slice(0, 2) : null, [tab, 'Box']);
  }
  for (const [row, tab] of [['Rename & search', 'tools'], ['Collection intel', 'intel'], ['Progress log', 'progress'], ['Settings', 'home']]) {
    const ok = await tap('nav[aria-label=Main] button', 'More') && await tap('.flat button', row);
    t.eq('More > ' + row + ' opens its screen under More', ok ? await at() : null, [tab, 'More', '']);
  }
  t.ok('Rename & search after Clean up > Tag opens on Rename, not on the tags', await page.evaluate(() => window.__qaFindLogic().state.toolsMode !== 'tags'));

  await s.set({ promoCodes: { fetchedAt: new Date().toISOString(), codes: [{ code: 'NAVCODE1', name: 'Nav', rewards: ['x'], expires: null, expired: false, source: 'LeekDuck', verified: true }] } });
  await tap('nav[aria-label=Main] button', 'Today');
  t.eq('Today no longer carries the promo codes', await page.locator('[data-promo-card]').count(), 0);
  await tap('nav[aria-label=Main] button', 'More');
  t.eq('More carries the promo codes', await page.locator('[data-promo-code]').count(), 1);
  t.eq('More has no Import roster button (the Import tab does this)', await page.getByRole('button', { name: 'Import roster', exact: true }).count(), 0);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
