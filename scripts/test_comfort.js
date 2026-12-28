#!/usr/bin/env node
/**
 * test_comfort.js - a disabled button says why; typed import text warns and survives a reload; reminders are listed under
 * Alerts until cleared; the Today cards can be put in another order. Needs playwright.
 */
const { checker, serveRepo } = require('./lib/testkit');
const t = checker();

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, x => x.abort());
  await page.addInitScript(() => { window.__noFirstRun = true; });
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const open = async () => { await page.waitForFunction(() => window.ScoutApp && window.ScoutComfort && window.ScoutApp.mechanics, null, { timeout: 30000 }); await page.waitForTimeout(800); };
  const wait = () => page.waitForTimeout(600);
  await page.goto(url, { waitUntil: 'load' }); await open();

  await page.evaluate(() => { const b = document.createElement('button'); b.id = 'off'; b.disabled = true; b.textContent = 'Mark 0 for trade'; document.body.appendChild(b); });
  await wait();
  t.eq('a disabled button says why', await page.evaluate(() => (document.getElementById('off').nextSibling || {}).textContent), 'Tick a Pokemon first.');
  await page.evaluate(() => { document.getElementById('off').disabled = false; });
  await wait();
  t.eq('and the reason goes when it works again', await page.locator('[data-why]').count(), 0);

  const leave = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  t.eq('nothing typed: leaving is not asked about', await leave(), false);
  await page.evaluate(() => window.ScoutApp.setState({ pasteDraft: '[{"name":"Mew"}]' }));
  await wait();
  t.eq('typed import text: the browser is asked to warn', await leave(), true);
  await page.evaluate(() => { window.onbeforeunload = null; });
  page.on('dialog', d => d.accept());
  await page.reload({ waitUntil: 'load' }); await open();
  t.eq('the text is still there after a reload', await page.evaluate(() => window.ScoutApp.state.pasteDraft), '[{"name":"Mew"}]');
  await page.evaluate(() => window.ScoutApp.setState({ pasteDraft: '' }));

  await page.locator('nav[aria-label=Main] button').filter({ hasText: 'Today' }).first().click(); await wait();
  await page.evaluate(() => window.ScoutApp.setState({ roster: [], addedPokemon: [{ idx: 'a', name: 'Sneasel', dex: 215, cp: 862, hp: 80 }] })); await wait();
  await page.evaluate(() => { window.ScoutApp.reminderItems = () => [{ id: 'ev:x', title: 'Spotlight starts soon', body: 'Starts 6 pm' }]; localStorage.removeItem('scout.inbox.v1'); window.ScoutComfort.run(); });   // drop alerts already filed from the real event list
  await wait();
  const inbox = page.locator('[data-inbox]');
  t.ok('a due reminder is listed under Alerts', /Alerts \(1\)/.test(await inbox.textContent()) && /Spotlight starts soon/.test(await inbox.textContent()));
  await inbox.locator('summary').click(); await inbox.getByRole('button', { name: 'Clear alerts' }).click(); await wait();
  t.eq('cleared alerts stay gone', await inbox.count(), 0);

  // The cards themselves: the direct children of Today, not the rows of the arranging list.
  const tops = () => page.evaluate(() => { const kids = [...document.querySelector('[data-do-now]').parentElement.children].filter(e => !e.matches('[data-arrange]')); const y = s => { const n = kids.find(e => e.textContent.trim().startsWith(s)); return n ? Math.round(n.getBoundingClientRect().top) : null; }; return { now: y('Do now'), planner: y('Event planner') }; });
  const panel = page.locator('[data-arrange]');
  await page.locator('[data-today-tail-toggle]').click(); await wait();
  const before = await tops();
  t.ok('Do now is above the Event planner at first', before.now < before.planner, before);
  await panel.getByRole('button', { name: 'Arrange cards' }).click(); await wait();
  for (let i = 0; i < 6; i++) { const up = panel.getByRole('button', { name: 'Move Event planner up' }); if (await up.isDisabled()) break; await up.click(); await wait(); }
  const after = await tops();
  t.ok('Event planner can be moved above Do now', after.planner < after.now, after);
  await panel.getByRole('button', { name: 'Reset order' }).click(); await wait();
  const reset = await tops();
  t.ok('and Reset puts it back', reset.now < reset.planner, reset);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
