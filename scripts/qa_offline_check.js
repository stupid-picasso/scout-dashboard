#!/usr/bin/env node
// A real offline launch. Installs the service worker over http, waits until the app shell is cached, takes the browser context offline
// (Playwright context.setOffline), reloads, and checks that the shell loads and the roster draws from the device copy.
//   - scripts/test_sw_offline.js covers the worker's code against stubs; this is the browser end to end (Chromium).
// USAGE: node scripts/qa_offline_check.js
const { session, close } = require('./qa/qa_lib.js');
const { serveRepo } = require('./lib/testkit');

const mon = (i, name, dex) => ({ idx: i, name, dex, cp: 500 + i, hp: 60 + i, atkIV: 10, defIV: 11, staIV: 12, ivAvg: 73.3, ivMeasured: true, ivSolved: true });
let bad = 0;
const check = (name, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (!ok && extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!ok) bad++; };

(async () => {
  const srv = await serveRepo({ noStore: false }); srv.unref();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const s = await session({ url, feed: false, promo: false });
  try {
    // 1. online: the worker installs, takes control and caches the shell
    await s.page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await s.page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(async () => { await s.page.reload({ waitUntil: 'load' }); });
    await s.page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
    const cached = await s.page.evaluate(async () => { const out = []; for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) out.push(new URL(r.url).pathname); } return out; });
    check('the service worker controls the page', true);
    check('the shell (index.html and the mechanics script) is cached', cached.some(p => /index\.html$|\/$/.test(p)) && cached.some(p => /pokemon-mechanics\.js$/.test(p)), cached);

    // 2. a roster that is on the device
    await s.page.waitForFunction(() => !!window.__qaFindLogic(), null, { timeout: 15000 });
    await s.set({ roster: [mon(1, 'Pikachu', 25), mon(2, 'Bulbasaur', 1), mon(3, 'Squirtle', 7)], addedPokemon: [] });
    await s.logic(l => { try { l.flushLocalSave(); } catch (e) {} return true; });
    check('the device copy is written', await s.page.evaluate(() => /Pikachu/.test(localStorage.getItem('scout.local.v1') || '')));

    // 3. offline, reload
    await s.ctx.setOffline(true);
    const net = await s.page.evaluate(() => fetch('/__no_such_file_' + Date.now(), { cache: 'no-store' }).then(r => 'reachable ' + r.status, () => 'offline')).catch(() => 'offline');
    check('the context is really offline (a network fetch fails)', net === 'offline' || /reachable 5\d\d/.test(net), net);
    await s.page.reload({ waitUntil: 'load' });
    await s.page.waitForFunction(() => document.body.innerText.length > 100, null, { timeout: 20000 });
    await s.page.waitForFunction(() => { const l = window.__qaFindLogic && window.__qaFindLogic(); return !!l && Array.isArray(l.state.roster) && l.state.roster.length >= 3; }, null, { timeout: 20000 }).catch(() => {});
    const st = await s.state();
    check('the app shell loads offline (the app mounted)', !!st && typeof st.tab === 'string', st && st.tab);
    check('the roster is back from the device copy', (st.roster || []).length === 3, (st.roster || []).length);
    await s.set({ tab: 'roster' });
    await s.page.waitForFunction(() => /Pikachu/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
    const text = await s.text();
    check('the roster renders (Pikachu, Bulbasaur, Squirtle on screen)', /Pikachu/.test(text) && /Bulbasaur/.test(text) && /Squirtle/.test(text));
    check('the offline launch ran under the worker', await s.page.evaluate(() => !!navigator.serviceWorker.controller));
  } catch (e) { check('no crash: ' + String(e && e.message || e).split('\n')[0], false); }
  await s.close().catch(() => {});
  await close();
  console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
