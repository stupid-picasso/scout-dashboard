#!/usr/bin/env node
// Every sprite ships as PNG plus a smaller WebP copy (scripts/make_webp.py); the app loads the WebP and falls back to the PNG.
// Run: node scripts/test_webp_sprites.js   (the browser part needs playwright; PW_CHROMIUM picks a Chromium binary)
const fs = require('fs'), path = require('path');
const { checker, serveRepo, REPO } = require('./lib/testkit');
const t = checker();
const dir = path.join(REPO, 'sprites'), names = fs.readdirSync(dir);
const pngs = names.filter(n => n.endsWith('.png'));
const webp = n => { try { return fs.readFileSync(path.join(dir, n.replace(/png$/, 'webp'))); } catch (e) { return Buffer.alloc(0); } };
const bad = pngs.filter(n => { const w = webp(n); return w.toString('latin1', 8, 12) !== 'WEBP' || w.length >= fs.statSync(path.join(dir, n)).size; });
t.ok('every sprites/*.png has a smaller WebP copy (python3 scripts/make_webp.py)', pngs.length > 1000 && !bad.length, bad.slice(0, 5));
t.ok('no WebP without its PNG', names.filter(n => n.endsWith('.webp')).every(n => pngs.includes(n.replace(/webp$/, 'png'))));

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP browser part (no playwright); ' + t.n + ' checks, ' + t.fail + ' failed'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const ctx = await br.newContext({ serviceWorkers: 'block' }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route(u => u.hostname !== '127.0.0.1', r => r.abort());
  await page.route(/\/data\/[^/?]+\.json/, r => r.abort());
  await page.route('**/sprites/4.webp', r => r.fulfill({ status: 404, body: 'gone' }));
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.innerText.length > 100, null, { timeout: 20000 });
  // Drive the app's own sprite ref on fresh <img> elements.
  const r = await page.evaluate(async () => {
    let app = null;
    for (const el of document.querySelectorAll('*')) {
      const k = Object.keys(el).find(k => k.startsWith('__reactFiber'));
      for (let f = k && el[k]; f && !app; f = f.return) {
        const n = f.stateNode;
        for (const c of [n, n && n.logic, n && n._logic]) if (c && typeof c.makeSpriteRefByDex === 'function') { app = c; break; }
      }
      if (app) break;
    }
    if (!app) return { noApp: true };
    const load = async (dex, form) => {
      const im = document.createElement('img'); document.body.appendChild(im);
      app.makeSpriteRefByDex(dex, form)(im);
      for (let i = 0; i < 100 && !/sprites\/[^/]+$/.test(im.getAttribute('src') || ''); i++) await new Promise(r => setTimeout(r, 50));
      await im.decode().catch(() => {});
      return { src: (im.getAttribute('src') || '').replace(/^.*(sprites\/)/, '$1'), w: im.naturalWidth };
    };
    return { plain: await load(1, ''), form: await load(25, 'no-such-form'), fallback: await load(4, '') };
  });
  t.eq('a sprite loads as WebP', r.plain, { src: 'sprites/1.webp', w: 256 });
  t.eq('a form without its own file shows the dex WebP', r.form, { src: 'sprites/25.webp', w: 256 });
  t.eq('WebP fails: the PNG is shown', r.fallback, { src: 'sprites/4.png', w: 256 });
  t.ok('no page error', !errs.length, errs);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
