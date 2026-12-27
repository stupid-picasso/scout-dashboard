#!/usr/bin/env node
/**
 * test_ios_scan_clear.js - CLEAR ROSTER in the iOS app can also delete the saved scan reads; a catch box counts as read only with
 * text, place and date; plain "Aura Wheel" has move numbers. The page part needs playwright (PW_CHROMIUM to point at a browser).
 */
const path = require('path');
const { checker, serveRepo, REPO, loadMechanics } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker();
const src = require('fs').readFileSync(path.join(REPO, 'Scout Dashboard.dc.html'), 'utf8');
const lookupMove = new Function('return ({' + src.match(/\n  lookupMove\(name\) \{[\s\S]*?\n  \}\n/)[0] + '}).lookupMove;')();
const mv = lookupMove.call({ moveKey: n => String(n || '').trim().toLowerCase(), mechanics: loadMechanics(), state: {} }, 'Aura Wheel');
t.eq('Aura Wheel is scored as the Electric one', mv && [mv.type, mv.power], ['Electric', 100]);

const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });
const detail = [line('9:41', 0.14, 0.03, 0.1), line('CP1191', 0.5, 0.1), line('Cramorant', 0.5, 0.44, 0.4, 0.035), line('109 / 109 HP', 0.5, 0.495, 0.3),
  line('20.69kg', 0.18, 0.56), line('0.87m', 0.82, 0.56), line('WEIGHT', 0.18, 0.585), line('HEIGHT', 0.82, 0.585)];
const box = (...more) => [line('CAUGHT IN THE WILD', 0.36, 0.7, 0.4), ...more];
const place = line('West Haven, CT, United States', 0.41, 0.73, 0.5), date = line('12/21/2025', 0.25, 0.76);
const caught = lines => { const r = createReader(); for (let i = 0; i < 3; i++) r.feed(detail, W, H); return r.feed(lines, W, H); };
t.eq('no date: not read yet', caught(box(place)).caughtDone, false);
t.eq('no place: not read yet', caught(box(date)).caughtDone, false);
t.eq('text, place and date: read', caught(box(place, date)).caughtDone, true);

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP page part (no playwright); ' + t.n + ' checks, ' + t.fail + ' failed'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const open = async native => {
    const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
    await page.addInitScript(n => {
      window.__noFirstRun = true;
      if (!n) return;
      window.__cleared = [];
      const status = { available: true, state: 'idle', frames: 0, log: '', read: { reads: [{ id: 'r1', name: 'Cramorant' }, { id: 'r2', name: 'Pidgey' }], ivs: [] } };
      window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: {
        status: () => Promise.resolve(status), clearReads: a => { window.__cleared.push(a.keep.length); return Promise.resolve(); },
        crop: () => Promise.resolve({ data: '' }), copyReads: () => Promise.resolve(), copyLog: () => Promise.resolve(), clearLog: () => Promise.resolve(),
        addListener: () => Promise.resolve({ remove() {} }) } } };
    }, native);
    await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
    await page.waitForSelector('nav[aria-label=Main] button', { timeout: 30000 });
    await page.waitForFunction(() => !!window.PokemonLazy, null, { timeout: 30000 });
    await page.locator('nav[aria-label=Main] button').filter({ hasText: 'Import' }).first().click();
    await page.waitForSelector('[data-scan-slot]', { state: 'attached' });
    await page.waitForTimeout(800);
    await page.locator('.seg button').filter({ hasText: 'Files' }).first().click();
    return { page, ctx, errs };
  };
  const box = p => p.getByRole('checkbox', { name: /Also delete saved scan reads/ });
  const arm = p => p.getByText(/^clear roster$/i).click();
  const yes = p => p.getByText(/^yes, delete all$/i).click();

  const web = await open(false);
  await arm(web.page);
  t.eq('browser: no scan reads tickbox', await box(web.page).count(), 0);
  t.eq('browser: no page errors', web.errs, []);
  await web.ctx.close();

  const app = await open(true), p = app.page;
  await arm(p); await p.getByText('Also delete saved scan reads (2)').waitFor();
  t.eq('app: ticked to start with', await box(p).isChecked(), true);
  await yes(p); await p.waitForTimeout(500);
  t.eq('app: the reads are deleted with the roster, no picture kept', await p.evaluate(() => window.__cleared), [0]);
  await arm(p); await p.getByText('Also delete saved scan reads (2)').waitFor();
  await box(p).click(); await yes(p); await p.waitForTimeout(500);
  t.eq('app: unticked, the reads stay', await p.evaluate(() => window.__cleared), [0]);
  t.eq('app: no page errors', app.errs, []);
  await br.close(); srv.close();
  t.exit();
})();
