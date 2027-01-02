#!/usr/bin/env node
/**
 * test_why_button_stays.js - the "Why KEEP?" button on a Pokemon's page is built once and left alone. Another feature used
 * the same data-why mark and removed it, so the two rebuilt it over and over, working through the whole roster each time.
 * Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const t = checker();

(async () => {
  const s = await session({ feed: false, width: 390, height: 844 }), p = s.page;
  await s.load(path.join(__dirname, 'fixtures', 'qa_roster.csv')); await p.waitForTimeout(2000);
  await s.set({ tab: 'roster' }); await p.waitForTimeout(1500);
  await p.locator('.rg-grid > *').first().click();
  await p.locator('[role=dialog] [data-why]').waitFor({ timeout: 30000 });
  await p.waitForTimeout(1000);
  await p.evaluate(() => { window.__why = document.querySelector('[role=dialog] [data-why]'); window.__built = 0;
    new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.hasAttribute('data-why')) window.__built++; }))).observe(document.body, { childList: true, subtree: true }); });
  await p.waitForTimeout(3000);
  t.eq('the button is the same one 3 s later, and was not rebuilt', await p.evaluate(() => [window.__why.isConnected, window.__built]), [true, 0]);
  await p.locator('[role=dialog] [data-why] button').first().click();
  await p.waitForTimeout(1000);
  t.eq('tapped, its reasons stay open', await p.locator('[role=dialog] [data-why] button').first().getAttribute('aria-expanded'), 'true');
  // The other feature still says why a button is off, and takes the line away again.
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  await p.evaluate(() => { const b = document.createElement('button'); b.disabled = true; b.textContent = 'Save key'; b.id = 'probe'; document.querySelector('[role=main]').appendChild(b); });
  await p.waitForTimeout(1500);
  const line = () => p.evaluate(() => { const n = document.getElementById('probe').nextElementSibling; return n ? n.textContent : ''; });
  t.eq('a switched-off button still gets its reason', await line(), 'Tick the age box above first.');
  await p.evaluate(() => { document.getElementById('probe').disabled = false; });
  await p.waitForTimeout(1500);
  t.eq('and loses it once it is on', await line(), '');
  t.eq('no page errors', s.errors, []);
  await s.ctx.close(); await close(); t.exit();
})().catch(e => { console.error(e); process.exit(1); });
