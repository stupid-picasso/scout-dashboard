#!/usr/bin/env node
/**
 * test_game_motion.js - the game-like motion (pokemon-lazy.js): stars for a measured spread, the float and verdict pop, the
 * Animations switch in Settings, Reduce Motion, the allowed durations, and no motion added to roster rows.
 */
const fs = require('fs'), path = require('path');
const { checker, serveRepo, REPO } = require('./lib/testkit');
const t = checker();
const src = fs.readFileSync(path.join(REPO, 'pokemon-mechanics.js'), 'utf8');
const block = src.slice(src.indexOf('game-like motion'), src.indexOf('LAZY-CODE-END', src.indexOf('game-like motion')));
const times = (block.match(/[ (:]\.\d+s\b|\b\d+ms\b/g) || []).map(v => Math.round(parseFloat(v.slice(v.match(/\d|\./).index)) * (/ms/.test(v) ? 1 : 1000)));
t.ok('only 100/160/240/360/520 ms', block.length > 500 && times.every(v => [100, 160, 240, 360, 520].includes(v)), times);
t.ok('only transform and opacity move', !/@keyframes[^']*(width|height|top|left|margin|color):/.test(block));
t.ok('the motion code never calls setState', !/setState/.test(block));

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
  await page.addInitScript(() => { window.__noFirstRun = true; if (!localStorage.getItem('qa-web')) window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
  const load = async () => {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.ScoutApp && window.ScoutApp.mechanics && window.ScoutLive, null, { timeout: 30000 });
  };
  await load();
  const open = async () => {
    await page.evaluate(() => window.ScoutApp.setState({ roster: [], ivOverrides: {}, removedIds: [], addedPokemon: [
      { idx: 'h', name: 'Pidgey', dex: 16, cp: 100, hp: 40, atkIV: 15, defIV: 15, staIV: 15, ivMeasured: true }, { idx: 'n', name: 'Zubat', dex: 41, cp: 90, hp: 40 }] }));
    await page.waitForTimeout(300);
    await page.evaluate(() => { const c = window.ScoutApp; c.openDetail(c.effectiveRosterForMatch()[0]); });
    await page.waitForSelector('.fx-star');
  };
  const anim = sel => page.evaluate(s => getComputedStyle(document.querySelector(s)).animationName, sel);
  const dur = sel => page.evaluate(s => parseFloat(getComputedStyle(document.querySelector(s)).animationDuration), sel);
  await open();
  t.eq('perfect spread: three stars, named', [await page.locator('.fx-star').count(), await page.locator('[aria-label="Perfect appraisal"]').count()], [3, 1]);
  t.eq('stars and verdict pop, the picture floats', [await anim('.fx-star'), await anim('.fx-verdict'), await anim('[aria-label="Pokemon details"] [style*="heroFloat"]')], ['fxPop', 'fxPop', 'fxFloat']);
  await page.evaluate(() => { const c = window.ScoutApp; c.closeDetail(); c.openDetail(c.effectiveRosterForMatch()[1]); });
  await page.waitForTimeout(500);
  t.eq('no IVs: no stars', await page.locator('.fx-star').count(), 0);
  await page.evaluate(() => window.ScoutApp.closeDetail());

  await page.locator('nav[aria-label=Main] button').filter({ hasText: 'More' }).first().click();
  await page.locator('.flat button').filter({ hasText: 'Settings' }).first().click();
  const sw = page.locator('[data-motion-toggle] input');
  await sw.waitFor();
  t.ok('Animations is on to begin with', await sw.isChecked());
  await sw.uncheck();
  t.ok('off: the app treats it as Reduce Motion', await page.evaluate(() => window.ScoutApp.reducedMotion()));
  await load();
  await open();
  t.ok('off after a restart: no float, and animations take no time', (await anim('[aria-label="Pokemon details"] [style*="heroFloat"]')) !== 'fxFloat' && (await dur('.om-arc')) < 0.001);
  await page.evaluate(() => localStorage.removeItem('scout-motion'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load();
  await open();
  t.ok('Reduce Motion: the same', (await anim('[aria-label="Pokemon details"] [style*="heroFloat"]')) !== 'fxFloat' && (await dur('.fx-star')) < 0.001);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => localStorage.setItem('qa-web', '1'));
  await load();
  await page.evaluate(() => { const c = window.ScoutApp; c.openDetail({ idx: 'h', name: 'Pidgey', dex: 16, cp: 100, hp: 40, atkIV: 15, defIV: 15, staIV: 15, ivMeasured: true }); });
  await page.waitForTimeout(800);
  t.eq('in the browser app nothing is added: no stars, the float as before', [await page.locator('.fx-star').count(), await anim('[aria-label="Pokemon details"] [style*="heroFloat"]')], [0, 'heroFloat']);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
