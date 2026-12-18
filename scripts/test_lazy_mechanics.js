#!/usr/bin/env node
// The big PvPoke cup tables, size cut-offs and simulator pool are not in index.html: the bundle embeds PokemonMechanics with them emptied and the app
// loads them from pokemon-lazy.js after mount (build_bundles.py, `// LAZY-BLOCKS:` in pokemon-mechanics.js). This pins:
//   1. pokemon-lazy.js carries exactly the full file's tables, the embedded copy has them empty, and loadLazy fills them in place (LEAGUES sees them);
//   2. the service worker precaches pokemon-lazy.js for offline use;
//   3. in a real browser the app loads the file, its cup tables appear and the keep core does not depend on it;
//   4. with the file missing the app still boots and every screen helper that reads the tables falls back (no page error).
// Run: node scripts/test_lazy_mechanics.js   (the browser part needs playwright; PW_CHROMIUM picks a Chromium binary)
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const { checker, loadMechanicsContext, serveRepo, REPO } = require('./lib/testkit');
const t = checker();
const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');

// ---- 1. the files
const mech = read('pokemon-mechanics.js');
const names = ((mech.match(/^\/\/ LAZY-BLOCKS:(.*)$/m) || [, ''])[1]).split(/\s+/).filter(Boolean);
t.ok('pokemon-mechanics.js names the lazy blocks', names.length >= 3 && names.includes('PVP_CUP_TABLES'), names);
const lazyCtx = { window: {} }; vm.createContext(lazyCtx);
let L = null; try { vm.runInContext(read('pokemon-lazy.js'), lazyCtx); L = lazyCtx.window.PokemonLazy; } catch (e) { t.ok('pokemon-lazy.js parses', false, String(e)); }
const full = loadMechanicsContext();
t.eq('pokemon-lazy.js holds exactly the lazy blocks', L && Object.keys(L), names);
t.ok('each lazy table equals the one in pokemon-mechanics.js', !!L && names.every(n => JSON.stringify(L[n]) === JSON.stringify(vm.runInContext(n, full.ctx))));

const idx = read('index.html');
const a = idx.indexOf('>', idx.indexOf('<script type="__bundler/manifest">')) + 1, man = JSON.parse(idx.slice(a, idx.indexOf('</script>', a)));
let embedded = null;
for (const e of Object.values(man)) if (e.mime === 'application/javascript') { const d = zlib.gunzipSync(Buffer.from(e.data, 'base64')).toString('utf8'); if (d.includes('window.PokemonMechanics = {')) embedded = d; }
t.ok('index.html embeds the mechanics', !!embedded);
const ectx = { window: { dispatchEvent() {} }, Event: function () {}, console }; vm.createContext(ectx);
if (embedded) vm.runInContext(embedded, ectx);
const em = ectx.window.PokemonMechanics;
t.ok('the embedded copy has the lazy tables empty', !!em && names.every(n => { const v = vm.runInContext(n, ectx); return Array.isArray(v) ? v.length === 0 : Object.keys(v).length === 0; }));
t.ok('the embedded copy is much smaller than the file', !!embedded && embedded.length < mech.length - 200000, embedded && embedded.length);
if (em && L) {
  t.ok('with the tables empty a cup has no table and a size is unknown (the fallback)', em.pvpTableFor('cup:mega@1500') === null && em.sizeInfoFor(1, '', 0.7) === null && em.pvpSimPool('great').length === 0);
  t.eq('loadLazy fills every table', em.loadLazy(L), names.length);
  t.ok('the cup table, the size data and the league simulator pool are there afterwards', em.pvpTableFor('cup:mega@1500') !== null && em.sizeInfoFor(1, '', 0.7) !== null && em.pvpSimPool('great').length > 0 && em.LEAGUES.great.sim.length > 0);
  t.eq('loadLazy twice changes nothing', em.loadLazy(L), 0);
  t.eq('loadLazy ignores garbage', [null, undefined, 5, 'x', {}, { PVP_CUP_TABLES: [] }].map(em.loadLazy), [0, 0, 0, 0, 0, 0]);
  t.eq('the full file is unaffected by loadLazy', full.m.loadLazy(L), 0);
}

// ---- 2. offline
const sw = read('sw.js');
t.ok('sw.js precaches pokemon-lazy.js with the shell', /SHELL_ASSETS = \[[^\]]*'\.\/pokemon-lazy\.js'/.test(sw));
t.ok('the component fetches it by that same relative name', /sc\.src = 'pokemon-lazy\.js'/.test(read('Scout Dashboard.dc.html')));
t.ok('the component never loads it from render (only from componentDidMount and the online retry)', (read('Scout Dashboard.dc.html').match(/loadLazyMech\(\)/g) || []).length === 3);

// ---- 3 and 4. a real browser
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP browser part (no playwright); ' + t.n + ' checks, ' + t.fail + ' failed'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const boot = async missing => {
    const ctx = await br.newContext({ serviceWorkers: 'block' }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net)/, r => r.abort());
    await page.route(/\/data\/[^/?]+\.json/, r => r.abort());
    if (missing) await page.route('**/pokemon-lazy.js*', r => r.fulfill({ status: 404, body: 'gone' }));
    await page.goto(base + 'index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.innerText.length > 100, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => { const m = window.PokemonMechanics; return { cup: !!m.pvpTableFor('cup:mega@1500'), size: !!m.sizeInfoFor(1, '', 0.7), sim: m.pvpSimPool('great').length, tier: !!m.pvpTierFor('melmetal', false, 'great'), text: document.body.innerText.length }; });
    await ctx.close();
    return { ...r, errs };
  };
  const ok = await boot(false), gone = await boot(true);
  t.ok('file present: the tables are filled in after the app mounts', ok.cup && ok.size && ok.sim > 0, ok);
  t.ok('file present: no page error', ok.errs.length === 0, ok.errs);
  t.ok('file missing: the app still renders and the keep core (league tiers) works', gone.text > 100 && gone.tier, gone);
  t.ok('file missing: the lazy tables stay empty and nothing throws', !gone.cup && !gone.size && gone.sim === 0 && gone.errs.length === 0, gone);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
