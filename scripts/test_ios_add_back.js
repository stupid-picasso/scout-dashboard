#!/usr/bin/env node
/**
 * test_ios_add_back.js - iPhone app: a read of a Pokemon that was deleted or transferred is skipped, with "Add it back";
 * the tap brings the old entry back and the read then updates it. Needs playwright (PW_CHROMIUM to point at a browser).
 */
const { checker, serveRepo } = require('./lib/testkit');
const t = checker();

const R = (id, name, cp, hp, extra) => ({ id, name, cp, hp: hp + ' / ' + hp, weight: '6.00kg', height: '0.30m', fast: 'Tackle', charged: ['Body Slam'], ...extra });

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
  await run(() => window.ScoutApp.setState({ roster: [], addedPokemon: [], ivOverrides: {}, removedIds: [], importHold: [] }));
  await wait();
  const rows = () => run(() => window.ScoutApp.effectiveRosterForMatch().map(p => ({ idx: p.idx, name: p.name, cp: p.cp, hp: p.hp, form: p.form, shiny: !!p.shiny, background: !!p.background,
    bgSus: !!p.backgroundSuspected, lucky: !!p.lucky, shadow: p.shadowPurified, maybe: p.maybe || [], quickMove: p.quickMove, weight: p.weight, catchDate: p.catchDate, dynamax: !!p.dynamax, maxGuardLevel: p.maxGuardLevel })));

  await page.locator('nav[aria-label=Main] button').filter({ hasText: 'Import' }).first().click();
  const card = page.locator('[data-screen-capture]');
  await card.waitFor();
  const show = async reads => { await run(r => { window.__status.read = { reads: r }; }, reads); await page.waitForTimeout(1800); };
  const tap = async name => { await card.getByRole('button', { name, exact: true }).click(); await wait(); };
  await show([R('a', 'Pidgey', 100, 40)]);
  await tap('Save to roster'); await tap('Save');
  const first = await rows();
  await run(idx => window.ScoutApp.setState({ removedIds: [idx] }), first[0].idx);
  await wait();
  t.eq('deleted', (await rows()).length, 0);
  await show([R('b', 'Pidgey', 100, 40)]);
  await tap('Save to roster');
  t.ok('skipped, with a way back', /you deleted or transferred it/.test(await card.innerText()) && await card.getByRole('button', { name: 'Add it back' }).count() === 1, await card.innerText());
  t.eq('nothing returns on its own', (await rows()).length, 0);
  await tap('Add it back');
  t.eq('the old entry is back', (await rows()).map(p => p.idx), [first[0].idx]);
  t.ok('and the read updates it, not a second one', (await card.innerText()).includes('0 new \u00b7 1 updated'), await card.innerText());
  await tap('Save');
  t.eq('still one', (await rows()).length, 1);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close(); t.exit();
})();
