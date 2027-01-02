#!/usr/bin/env node
/**
 * test_app_one_row.js - iPhone app: the controls above the Box and Battle lists are one row, nothing is lost behind it, and a
 * scrolled Battle header keeps the league button. Needs playwright (PW_CHROMIUM).
 */
const { checker, serveRepo } = require('./lib/testkit');
const t = checker();

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
  await page.addInitScript(() => {
    window.__noFirstRun = true;
    const status = window.__status = { available: true, state: 'idle', mode: 'details', read: { reads: [] } };
    const ok = () => Promise.resolve();
    window.__kept = null;
    window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: {
      start: ok, stop: ok, status: () => Promise.resolve(status), showWindow: ok, copyReads: ok, copyLog: ok, clearLog: ok, setFlag: ok,
      crop: () => Promise.resolve({ data: '/9j/2wBDAAEBAQE=' }), clearReads: a => { window.__kept = a.keep; return ok(); } } } };
  });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.ScoutApp && window.ScoutLive && window.ScoutApp.mechanics, null, { timeout: 30000 });
  const wait = () => page.waitForTimeout(500);
  const run = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.ScoutApp._advice && window.ScoutOneRow, null, { timeout: 30000 });
  const settle = () => page.waitForTimeout(700);
  await page.setViewportSize({ width: 393, height: 852 });
  await run(() => { const c = window.ScoutApp; const names = ['Sharpedo', 'Sableye', 'Azumarill', 'Clefable', 'Lanturn', 'Medicham', 'Bisharp', 'Skeledirge', 'Tinkaton', 'Gastrodon', 'Malamar', 'Registeel'];
    c.setState({ roster: names.map((n, i) => ({ idx: 'r' + i, name: n, dex: c.mechanics.resolveDexByName(n), cp: 1400 + i, hp: 100, atkIV: 2, defIV: 14, staIV: 14, ivAvg: 66, ivMeasured: true, lvlMin: 20, lvlMax: 20, shadowPurified: '0', great: {}, ultra: {}, little: {} })), addedPokemon: [], ivOverrides: {}, removedIds: [] }); });
  const tab = async n => { await page.locator('nav[aria-label=Main] button').filter({ hasText: n }).first().click(); await settle(); };
  const top = sel => run(s => Math.round(document.querySelector(s).getBoundingClientRect().top), sel);
  const seen = sel => page.locator(sel).first().isVisible();
  const chip = n => '[role=button][aria-label="' + n + '"]';
  await tab('Box');
  t.ok('Box: the list starts high up', await top('.rg-grid') < 320, await top('.rg-grid'));
  t.eq('Box: chips folded away', await seen(chip('Lucky')), false);
  await page.locator('[data-toggle=filter]').click(); await settle();
  t.eq('Filter shows the chips and Select', [await seen(chip('Lucky')), await page.locator('[role=main]').getByRole('button', { name: /^select$/i }).isVisible()], [true, true]);
  await page.locator(chip('Lucky')).click(); await settle();
  await page.locator('[data-toggle=filter]').click(); await settle();
  t.eq('the button names the filter in use', await page.locator('[data-toggle=filter]').innerText(), 'Lucky');
  await page.locator('[data-toggle=filter]').click(); await settle();
  await page.locator(chip('All')).click(); await settle();
  await page.locator('[data-pick=sort]').selectOption({ index: 1 }); await settle();
  t.eq('Sort still sorts', await run(() => document.querySelector('select[aria-label="Sort roster"]').selectedIndex), 1);
  await page.locator('[data-toggle=search]').click(); await settle();
  t.eq('Search opens the plain-words box', await seen('details[data-tool=search][open]'), true);
  await tab('Battle');
  t.ok('Battle: the list starts high up', await top('.go-sec') < 280, await top('.go-sec'));
  t.eq('Battle: old rows folded away', [await seen(chip('Ultra \u22641500')), await seen('[data-pvp-view]'), await seen('details[data-tool=team]')], [false, false, false]);
  await page.locator('[data-pick=league]').selectOption({ index: 1 }); await settle();
  t.eq('the league picker shows the league in use', await page.locator('[data-pick=league]').evaluate(s => s.selectedIndex), 1);
  await page.locator('[data-pick=league]').selectOption({ index: 4 }); await settle();
  t.eq('Season: a cup picker, its text behind the button', [await seen('[data-pick=cup]'), await seen('[data-toggle=about]')], [true, true]);
  await page.locator('[data-pick=view]').selectOption({ index: 1 }); await settle();
  t.eq('the picker switches to Meta', await seen('[data-pvp-meta]'), true);
  await page.locator('[data-pick=view]').selectOption({ index: 0 }); await settle();
  await page.locator('[data-toggle=log]').click(); await settle();
  t.eq('Log opens the battle log', await seen('details[data-tool=team][open]'), true);
  await page.mouse.move(200, 500);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 150); await page.waitForTimeout(150); }
  await settle();
  t.eq('scrolled: the header keeps the league button', await seen('[data-one-head]'), true);
  t.eq('the header button shows the league name alone, so it is not cut off', await page.locator('[data-one-head]').evaluate(s => Array.from(s.options).filter(o => /\u2264|\d{3}/.test(o.textContent)).map(o => o.textContent)), []);
  await page.evaluate(() => window.ScoutApp.goToTab('home')); await settle(); await settle();
  t.eq('Settings keeps its own folding headers', [await page.locator('[data-fold-head]').count() > 0, await page.locator('[data-one-row],[data-one-head]').count()], [true, 0]);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close(); t.exit();
})().catch(e => { console.error(e); process.exit(1); });
