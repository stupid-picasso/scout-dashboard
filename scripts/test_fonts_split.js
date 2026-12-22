#!/usr/bin/env node
// The fonts and the touch icon are not inside index.html (test PWA-12 keeps it under 1.86 MB): scripts/build_index.js moves the bundle's @font-face rules,
// with their font data, into app-fonts.js, and points the icon at icons/apple-touch-icon.png. This pins:
//   1. index.html has no embedded font or @font-face, keeps at least 80,000 bytes free, and app-fonts.js holds exactly the bundle's fonts;
//   2. the service worker precaches app-fonts.js and serves it from the cache;
//   3. in a real browser the fonts load: over http under the page's CSP, and from file://; with the file missing the app still boots.
// Run: node scripts/test_fonts_split.js   (the browser part needs playwright; PW_CHROMIUM picks a Chromium binary)
const fs = require('fs'), path = require('path'), vm = require('vm');
const { checker, serveRepo, REPO } = require('./lib/testkit');
const t = checker();
const read = f => { try { return fs.readFileSync(path.join(REPO, f), 'utf8'); } catch (e) { return ''; } };
const island = (html, n) => { const a = html.indexOf('>', html.indexOf('<script type="__bundler/' + n + '">')) + 1; return JSON.parse(html.slice(a, html.indexOf('</script>', a))); };

// ---- 1. the files
const idx = read('index.html'), bundle = read('Scout Dashboard.html'), js = read('app-fonts.js');
const fonts = Object.values(island(bundle, 'manifest')).filter(e => /^font\//.test(e.mime));
t.ok('the single-file bundle still carries its fonts', fonts.length === 10, fonts.length);
t.ok('index.html embeds no font', !Object.values(island(idx, 'manifest')).some(e => /^font\//.test(e.mime)));
t.ok('index.html has no @font-face rule', !/@font-face\s*\{/.test(island(idx, 'template')));
t.ok('index.html loads app-fonts.js', island(idx, 'template').includes("s.src='app-fonts.js';document.head.appendChild(s)"));
const size = Buffer.byteLength(idx);
t.ok('index.html is at least 80,000 bytes under its old size (1,859,460)', size <= 1779460, size);
let css = '';
try { const doc = { createElement: () => ({}), head: { appendChild: s => { css = s.textContent; } } }; vm.runInNewContext(js, { document: doc }); } catch (e) { t.ok('app-fonts.js runs', false, String(e)); }
t.eq('app-fonts.js has one @font-face rule per font', (css.match(/@font-face\s*\{/g) || []).length, fonts.length);
t.ok('every font of the bundle is in app-fonts.js byte for byte', fonts.length > 0 && fonts.every(f => css.includes('data:' + f.mime + ';base64,' + f.data)));

// ---- 2. offline
const sw = read('sw.js');
t.ok('sw.js precaches app-fonts.js', /IMMUTABLE_ASSETS = \[[^\]]*'\.\/app-fonts\.js'/.test(sw));
const imm = vm.runInNewContext('(' + (sw.match(/function isImmutable\(pathname\) \{[\s\S]*?\n\}/) || ['function(){return false}'])[0] + ')');
t.ok('sw.js serves it from the cache', imm('/scout-dashboard/app-fonts.js') && !imm('/scout-dashboard/index.html'));

// ---- 3. a real browser
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP browser part (no playwright); ' + t.n + ' checks, ' + t.fail + ' failed'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const boot = async (url, missing) => {
    const ctx = await br.newContext({ serviceWorkers: 'block' }), page = await ctx.newPage(), errs = [], csp = [];
    page.on('pageerror', e => errs.push(String(e)));
    page.on('console', m => { if (/Content Security Policy/i.test(m.text()) && /font|app-fonts/i.test(m.text())) csp.push(m.text().slice(0, 200)); });
    await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net)/, r => r.abort());
    await page.route(/\/data\/[^/?]+\.json/, r => r.abort());
    if (missing) await page.route('**/app-fonts.js*', r => r.fulfill({ status: 404, body: 'gone' }));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.innerText.length > 100, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    const r = await page.evaluate(async () => {
      const faces = [...document.fonts], got = await Promise.all(faces.map(f => f.load().then(() => 1, () => 0)));
      return { faces: faces.length, loaded: got.reduce((a, b) => a + b, 0), text: document.body.innerText.length };
    });
    await ctx.close();
    return { ...r, errs, csp };
  };
  const web = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  for (const [name, url] of [['http', web], ['file://', 'file://' + path.join(REPO, 'index.html')]]) {
    const r = await boot(url, false);
    t.ok(name + ': every font face loads, no CSP refusal, no page error', r.faces === fonts.length && r.loaded === fonts.length && !r.csp.length && !r.errs.length, r);
  }
  const gone = await boot(web, true);
  t.ok('app-fonts.js missing: the app still renders with system fonts and no page error', gone.text > 100 && gone.faces === 0 && !gone.errs.length, gone);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
