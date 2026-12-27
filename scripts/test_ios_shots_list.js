#!/usr/bin/env node
/**
 * test_ios_shots_list.js - the iPhone app: IV screenshots are read as IVs, and "Check my list live" feeds the screen's tiles into
 * the Check against the game compare. Also the reader takes the list's count from its header. Needs playwright.
 */
const fs = require('fs');
const path = require('path');
const { checker, serveRepo, REPO } = require('./lib/testkit');
const t = checker();

const src = fs.readFileSync(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'), 'utf8');
const r = new Function(src + '\nreturn createReader();')();
r.setData(JSON.stringify({ species: ['Sneasel'], cpm: {}, fast: [], charged: [] }));
r.setMode('grid');
const head = r.feed([{ t: 'POKEMON 1,462 / 1,475', x: 0.3, y: 0.08, w: 0.4, h: 0.02 }], 1206, 2622, {});
t.eq('the reader takes the count from the list header', head.head, { n: 1462, max: 1475 });
r.setMode('grid');
t.eq('a new pass forgets it', r.feed([], 1206, 2622, {}).head, null);

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, x => x.abort());
  await page.addInitScript(() => {
    window.__noFirstRun = true;
    const status = window.__status = { available: true, state: 'idle', mode: 'details', read: { reads: [] } };
    const ok = () => Promise.resolve();
    window.__calls = [];
    window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: {
      start: a => { window.__calls.push('start ' + a.mode); return ok(); }, stop: ok, status: () => Promise.resolve(status), showWindow: ok, copyReads: ok, copyLog: ok, clearLog: ok, setFlag: ok,
      crop: () => Promise.resolve({ data: '' }), clearReads: ok, importPhotos: a => { window.__calls.push('shots ' + a.mode); return Promise.resolve({ read: 1, picked: 1 }); } } } };
  });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.ScoutApp && window.ScoutCapture && window.ScoutApp.mechanics, null, { timeout: 30000 });
  const wait = () => page.waitForTimeout(600);
  await page.locator('nav[aria-label=Main] button').filter({ hasText: 'Import' }).first().click();
  const card = page.locator('[data-screen-capture]');
  await card.waitFor();
  await card.getByRole('button', { name: 'Read IV screenshots' }).click(); await wait();
  await card.getByRole('button', { name: 'Read screenshots', exact: true }).click(); await wait();
  t.eq('each screenshot button says what to read', await page.evaluate(() => window.__calls), ['shots ivs', 'shots details']);

  await page.evaluate(() => window.ScoutApp.setState({ roster: [], addedPokemon: [{ idx: 'a', name: 'Sneasel', dex: 215, cp: 862, hp: 80 }, { idx: 'b', name: 'Sneasel', dex: 215, cp: 500, hp: 60 }], removedIds: [] }));
  await wait();
  const list = page.locator('[data-list-live]');
  await page.getByRole('button', { name: 'Photos and video' }).first().click(); await wait();
  const media = page.locator('[data-shots-media]');
  await media.getByRole('button', { name: 'Read IV screenshots' }).click(); await wait();
  t.eq('the same readers are under Photos and video', await page.evaluate(() => window.__calls.slice(2)), ['shots ivs']);
  t.ok('and after a read the Scan screen opens to check and save', await card.isVisible());
  await page.getByRole('button', { name: 'Photos and video' }).first().click(); await wait();
  await list.getByRole('button', { name: 'Check my list live' }).click(); await wait();
  await page.evaluate(() => { window.__status.mode = 'grid'; window.__status.read = { tiles: [{ name: 'Sneasel', cp: 862, n: 1 }, { name: 'Sneasel', cp: 1169, n: 1 }], head: { n: 2, max: 1475 } }; });
  await list.getByRole('button', { name: 'Stop and compare' }).click(); await wait();
  const res = await page.evaluate(() => { const g = window.ScoutApp.state.gridRes; return g && { read: g.count.read, header: g.count.header, missing: g.missingInApp.map(x => x.cp), extra: g.extraInApp.map(x => x.cp), pairs: g.pairs.length }; });
  t.eq('live tiles reach the compare with the count', res && [res.read, res.header], [2, 2]);
  t.ok('and it finds the difference between the game and the app', !!res && (res.pairs > 0 || (res.missing.includes(1169) && res.extra.includes(500))), res);
  t.eq('the list pass was started in grid mode', await page.evaluate(() => window.__calls.filter(x => x === 'start grid').length), 1);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
